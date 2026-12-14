// Hardhat Ignition module: deploys the BroTrustMe contract.
// Run against the local node with:
//   npx hardhat ignition deploy ./ignition/modules/BroTrustMe.js --network localhost
// The deployed address is printed and saved in
//   ignition/deployments/chain-31337/deployed_addresses.json

const { buildModule } = require("@nomicfoundation/hardhat-ignition/modules");

module.exports = buildModule("BroTrustMeModule", (m) => {
  // The constructor takes no arguments, so there are no parameters.
  const broTrustMe = m.contract("BroTrustMe");

  return { broTrustMe };
});
