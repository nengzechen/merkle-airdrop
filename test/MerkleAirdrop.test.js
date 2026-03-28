const { expect } = require("chai");
const { ethers } = require("hardhat");
const { StandardMerkleTree } = require("@openzeppelin/merkle-tree");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("MerkleAirdrop", function () {
  let owner, alice, bob, carol, dave;
  let token, airdrop;
  let tree, root;

  const CLIFF = 30 * 24 * 3600;     // 30 days
  const VESTING = 365 * 24 * 3600;  // 1 year

  const ALLOCATIONS = () => [
    [alice.address, ethers.parseEther("1000").toString()],
    [bob.address,   ethers.parseEther("2000").toString()],
    [carol.address, ethers.parseEther("500").toString()],
  ];

  beforeEach(async () => {
    [owner, alice, bob, carol, dave] = await ethers.getSigners();

    const AirdropToken = await ethers.getContractFactory("AirdropToken");
    token = await AirdropToken.deploy("Test Token", "TST", ethers.parseEther("10000000"));

    // Build Merkle tree
    const allocs = ALLOCATIONS();
    tree = StandardMerkleTree.of(allocs, ["address", "uint256"]);
    root = tree.root;

    const now = await time.latest();
    const MerkleAirdrop = await ethers.getContractFactory("MerkleAirdrop");
    airdrop = await MerkleAirdrop.deploy(
      await token.getAddress(),
      root,
      now + 1,   // start 1 second from now
      CLIFF,
      VESTING
    );

    // Fund airdrop contract
    await token.transfer(await airdrop.getAddress(), ethers.parseEther("3500"));
  });

  function getProof(address, amount) {
    for (const [i, v] of tree.entries()) {
      if (v[0] === address) return tree.getProof(i);
    }
    throw new Error("Address not in tree");
  }

  describe("Deployment", () => {
    it("stores correct merkle root", async () => {
      expect(await airdrop.merkleRoot()).to.equal(root);
    });

    it("stores correct vesting params", async () => {
      expect(await airdrop.cliffDuration()).to.equal(CLIFF);
      expect(await airdrop.vestingDuration()).to.equal(VESTING);
    });
  });

  describe("Cliff Protection", () => {
    it("reverts if cliff has not been reached", async () => {
      const proof = getProof(alice.address, ethers.parseEther("1000").toString());
      await expect(
        airdrop.connect(alice).claim(ethers.parseEther("1000"), proof)
      ).to.be.revertedWithCustomError(airdrop, "CliffNotReached");
    });
  });

  describe("Claiming after cliff", () => {
    beforeEach(async () => {
      // Advance past cliff (30 days)
      await time.increase(CLIFF + 1);
    });

    it("alice can claim partial vested amount after cliff", async () => {
      const proof = getProof(alice.address, ethers.parseEther("1000").toString());
      await airdrop.connect(alice).claim(ethers.parseEther("1000"), proof);

      const claimed = await airdrop.claimed(alice.address);
      expect(claimed).to.be.gt(0n);
      expect(claimed).to.be.lt(ethers.parseEther("1000")); // not fully vested yet
      console.log(`    Alice claimed: ${ethers.formatEther(claimed)} TST after cliff`);
    });

    it("reverts with invalid proof", async () => {
      const proof = getProof(alice.address, ethers.parseEther("1000").toString());
      // Wrong amount in claim
      await expect(
        airdrop.connect(alice).claim(ethers.parseEther("9999"), proof)
      ).to.be.revertedWithCustomError(airdrop, "InvalidProof");
    });

    it("reverts if wrong address uses alice's proof", async () => {
      const proof = getProof(alice.address, ethers.parseEther("1000").toString());
      await expect(
        airdrop.connect(dave).claim(ethers.parseEther("1000"), proof)
      ).to.be.revertedWithCustomError(airdrop, "InvalidProof");
    });

    it("cannot claim more than vested", async () => {
      const proof = getProof(alice.address, ethers.parseEther("1000").toString());
      // First claim
      await airdrop.connect(alice).claim(ethers.parseEther("1000"), proof);
      const claimedAfterFirst = await airdrop.claimed(alice.address);

      // Freeze the next block timestamp so no additional time passes
      const currentTime = await time.latest();
      await time.setNextBlockTimestamp(currentTime);

      // Second claim at the exact same timestamp — nothing new has vested
      await expect(
        airdrop.connect(alice).claim(ethers.parseEther("1000"), proof)
      ).to.be.revertedWithCustomError(airdrop, "NothingToClaim");
    });

    it("dave (not in tree) cannot claim", async () => {
      const fakeProof = [ethers.keccak256("0xdeadbeef")];
      await expect(
        airdrop.connect(dave).claim(ethers.parseEther("1000"), fakeProof)
      ).to.be.revertedWithCustomError(airdrop, "InvalidProof");
    });
  });

  describe("Vesting progression", () => {
    it("full amount claimable at end of vesting", async () => {
      await time.increase(VESTING + 1);

      const aliceProof = getProof(alice.address, ethers.parseEther("1000").toString());
      await airdrop.connect(alice).claim(ethers.parseEther("1000"), aliceProof);

      const claimed = await airdrop.claimed(alice.address);
      expect(claimed).to.equal(ethers.parseEther("1000"));
    });

    it("multiple partial claims work correctly", async () => {
      await time.increase(CLIFF + 1);
      const proof = getProof(bob.address, ethers.parseEther("2000").toString());

      // Claim #1
      await airdrop.connect(bob).claim(ethers.parseEther("2000"), proof);
      const claimed1 = await airdrop.claimed(bob.address);

      // Advance more time
      await time.increase(VESTING / 4);

      // Claim #2
      await airdrop.connect(bob).claim(ethers.parseEther("2000"), proof);
      const claimed2 = await airdrop.claimed(bob.address);

      expect(claimed2).to.be.gt(claimed1);
      console.log(`    Bob claim 1: ${ethers.formatEther(claimed1)} TST`);
      console.log(`    Bob claim 2: ${ethers.formatEther(claimed2)} TST (cumulative)`);
    });

    it("vestingProgress returns correct fraction", async () => {
      await time.increase(VESTING / 2);
      const { numerator, denominator } = await airdrop.vestingProgress();
      // Should be approximately 50%
      const percent = (Number(numerator) / Number(denominator)) * 100;
      expect(percent).to.be.closeTo(50, 1);
    });
  });

  describe("Sweep unclaimed tokens", () => {
    it("owner can sweep after vesting ends", async () => {
      await time.increase(VESTING + 1);
      const contractBalance = await token.balanceOf(await airdrop.getAddress());
      const ownerBalanceBefore = await token.balanceOf(owner.address);
      await airdrop.sweepUnclaimed(owner.address);
      const ownerBalanceAfter = await token.balanceOf(owner.address);
      expect(ownerBalanceAfter).to.equal(ownerBalanceBefore + contractBalance);
    });

    it("reverts sweep before vesting ends", async () => {
      await expect(
        airdrop.sweepUnclaimed(owner.address)
      ).to.be.revertedWithCustomError(airdrop, "VestingNotComplete");
    });
  });
});
