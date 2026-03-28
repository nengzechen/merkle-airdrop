/**
 * Merkle Tree Generator
 *
 * Generates a Merkle tree from a list of (address, amount) pairs.
 * Outputs the root and proofs for each address.
 *
 * Usage: node scripts/generateMerkleTree.js
 */
const { StandardMerkleTree } = require("@openzeppelin/merkle-tree");
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");

// ── Configuration ───────────────────────────────────────────────────────────
const AIRDROP_LIST = [
  { address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", amount: "1000" },
  { address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", amount: "2000" },
  { address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906", amount: "1500" },
  { address: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65", amount: "3000" },
  { address: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc", amount: "500"  },
];

function main() {
  console.log("Generating Merkle tree for airdrop...\n");

  // Build leaf values: [address, amount_in_wei]
  const values = AIRDROP_LIST.map(({ address, amount }) => [
    address,
    ethers.parseEther(amount).toString(),
  ]);

  // Build tree using OpenZeppelin standard encoding
  const tree = StandardMerkleTree.of(values, ["address", "uint256"]);

  console.log("Merkle Root:", tree.root);
  console.log("\nProofs per address:");
  console.log("─".repeat(80));

  const output = {
    root: tree.root,
    entries: [],
  };

  for (const [i, v] of tree.entries()) {
    const proof = tree.getProof(i);
    const entry = {
      address: v[0],
      amount: v[1],
      amountFormatted: ethers.formatEther(v[1]) + " tokens",
      proof,
    };
    output.entries.push(entry);

    console.log(`Address: ${v[0]}`);
    console.log(`Amount:  ${ethers.formatEther(v[1])} tokens`);
    console.log(`Proof:   ${JSON.stringify(proof)}`);
    console.log();
  }

  // Save to file
  const outPath = path.join(__dirname, "../airdrop-proofs.json");
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(`\nFull proofs saved to: ${outPath}`);
  console.log("\nDeploy contract with root:", tree.root);
}

main();
