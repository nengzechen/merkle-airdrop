# Merkle Airdrop with Linear Vesting

Gas-efficient token airdrop using Merkle proofs with linear vesting and cliff period. This is the same pattern used by Uniswap, ENS, Optimism, and Arbitrum for their token distributions.

## Why Merkle?

Traditional airdrops store every eligible address on-chain -> O(n) storage -> expensive.
Merkle airdrop stores only a 32-byte root -> O(1) storage -> ~10x cheaper.

## Vesting Schedule

```
                cliff                       end
                  |                          |
 locked:          |XXXXXXXXXXXXXXXXXXXXXXXX  |  unlocked: 100%
                  |  linear unlock ->->->->  |
```

## Contracts

| Contract | Description |
|---|---|
| `AirdropToken` | ERC-20 with ERC20Permit (gasless approvals) |
| `MerkleAirdrop` | Merkle proof claim + linear vesting with cliff |

## Quick Start

```bash
npm install
node scripts/generateMerkleTree.js   # generates proofs JSON
npx hardhat test
```

## Claiming Flow

1. Off-chain: generate Merkle tree from eligibility list -> get root + proofs
2. Deploy `MerkleAirdrop` with the root
3. Fund the contract with tokens
4. Users call `claim(totalAmount, proof)` to claim vested tokens
5. After vesting ends, owner can sweep any unclaimed tokens

## Security

- Double-claim protected: tracks `claimed[address]`
- Cliff enforcement: reverts before cliff timestamp
- Proof verification: impossible to claim without valid Merkle proof
- Atomic partial claims: users can claim multiple times as vesting progresses
