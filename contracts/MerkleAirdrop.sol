// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title MerkleAirdrop
 * @notice Gas-efficient airdrop: stores only a Merkle root on-chain.
 *         Recipients provide a proof to claim. Supports linear vesting with cliff.
 *
 * @dev Vesting schedule:
 *      - Before cliff: 0% claimable
 *      - cliff → end: linearly unlocks from 0% to 100%
 *      - After end: 100% claimable
 *
 *      Leaf encoding: keccak256(abi.encodePacked(account, totalAmount))
 *      This matches OpenZeppelin MerkleTree standard leaf encoding.
 */
contract MerkleAirdrop is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    bytes32 public immutable merkleRoot;

    uint256 public immutable startTime;    // When vesting starts (cliff begins)
    uint256 public immutable cliffDuration; // Seconds until first tokens unlock
    uint256 public immutable vestingDuration; // Total vesting period from startTime

    /// @notice Total amount claimed per account
    mapping(address => uint256) public claimed;

    event Claimed(address indexed account, uint256 amount);
    event SweepUnclaimed(address indexed to, uint256 amount);

    error AlreadyFullyClaimed();
    error InvalidProof();
    error CliffNotReached();
    error NothingToClaim();
    error VestingNotComplete();

    constructor(
        address _token,
        bytes32 _merkleRoot,
        uint256 _startTime,
        uint256 _cliffDuration,
        uint256 _vestingDuration
    ) Ownable(msg.sender) {
        require(_token != address(0), "Invalid token");
        require(_merkleRoot != bytes32(0), "Invalid root");
        require(_vestingDuration > 0, "Vesting duration must be > 0");
        require(_cliffDuration <= _vestingDuration, "Cliff > vesting duration");
        require(_startTime >= block.timestamp, "Start in the past");

        token = IERC20(_token);
        merkleRoot = _merkleRoot;
        startTime = _startTime;
        cliffDuration = _cliffDuration;
        vestingDuration = _vestingDuration;
    }

    /**
     * @notice Claim unlocked tokens with a Merkle proof
     * @param totalAmount Total amount this address is entitled to (leaf value)
     * @param proof Merkle proof from the off-chain tree
     */
    function claim(uint256 totalAmount, bytes32[] calldata proof) external nonReentrant {
        // Verify cliff
        if (block.timestamp < startTime + cliffDuration) revert CliffNotReached();

        // Verify proof
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(msg.sender, totalAmount))));
        if (!MerkleProof.verify(proof, merkleRoot, leaf)) revert InvalidProof();

        // Calculate vested amount
        uint256 vested = _vestedAmount(totalAmount);
        uint256 claimable = vested - claimed[msg.sender];
        if (claimable == 0) revert NothingToClaim();

        claimed[msg.sender] += claimable;
        token.safeTransfer(msg.sender, claimable);

        emit Claimed(msg.sender, claimable);
    }

    /**
     * @notice Calculate how much an account can currently claim
     * @param account The address to check
     * @param totalAmount Total allocation (from the Merkle tree)
     */
    function claimableAmount(address account, uint256 totalAmount) external view returns (uint256) {
        if (block.timestamp < startTime + cliffDuration) return 0;
        return _vestedAmount(totalAmount) - claimed[account];
    }

    /**
     * @notice Calculate vested amount for a given total allocation
     */
    function _vestedAmount(uint256 totalAmount) internal view returns (uint256) {
        if (block.timestamp >= startTime + vestingDuration) {
            return totalAmount;
        }
        uint256 elapsed = block.timestamp - startTime;
        return (totalAmount * elapsed) / vestingDuration;
    }

    /**
     * @notice Owner can sweep unclaimed tokens after vesting is complete
     */
    function sweepUnclaimed(address to) external onlyOwner {
        if (block.timestamp < startTime + vestingDuration) revert VestingNotComplete();
        uint256 balance = token.balanceOf(address(this));
        token.safeTransfer(to, balance);
        emit SweepUnclaimed(to, balance);
    }

    /// @notice Get current vesting progress as a fraction (numerator / denominator)
    function vestingProgress() external view returns (uint256 numerator, uint256 denominator) {
        denominator = vestingDuration;
        if (block.timestamp <= startTime) return (0, denominator);
        if (block.timestamp >= startTime + vestingDuration) return (denominator, denominator);
        numerator = block.timestamp - startTime;
    }
}
