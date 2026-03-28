const { ethers } = require("hardhat");
const { StandardMerkleTree } = require("@openzeppelin/merkle-tree");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying with:", deployer.address);

  // 1. Deploy token
  const AirdropToken = await ethers.getContractFactory("AirdropToken");
  const token = await AirdropToken.deploy(
    "Example DAO Token",
    "EDAO",
    ethers.parseEther("100000000") // 100M total supply
  );
  await token.waitForDeployment();
  console.log("AirdropToken:", await token.getAddress());

  // 2. Build Merkle tree
  const airdropList = [
    ["0x70997970C51812dc3A010C7d01b50e0d17dc79C8", ethers.parseEther("1000").toString()],
    ["0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", ethers.parseEther("2000").toString()],
    ["0x90F79bf6EB2c4f870365E785982E1f101E93b906", ethers.parseEther("1500").toString()],
  ];
  const tree = StandardMerkleTree.of(airdropList, ["address", "uint256"]);
  console.log("Merkle root:", tree.root);

  // 3. Deploy airdrop (6 month cliff, 2 year vest)
  const now = Math.floor(Date.now() / 1000);
  const MerkleAirdrop = await ethers.getContractFactory("MerkleAirdrop");
  const airdrop = await MerkleAirdrop.deploy(
    await token.getAddress(),
    tree.root,
    now,                  // startTime = now
    180 * 24 * 3600,      // 6 month cliff
    2 * 365 * 24 * 3600   // 2 year total vesting
  );
  await airdrop.waitForDeployment();
  console.log("MerkleAirdrop:", await airdrop.getAddress());

  // 4. Fund the airdrop contract
  const totalAirdrop = ethers.parseEther("4500"); // sum of all allocations
  await token.transfer(await airdrop.getAddress(), totalAirdrop);
  console.log(`Funded airdrop contract with ${ethers.formatEther(totalAirdrop)} EDAO`);
}

main().catch((e) => { console.error(e); process.exit(1); });
