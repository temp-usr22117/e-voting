require("@nomicfoundation/hardhat-ethers");
const { subtask } = require("hardhat/config");
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");
// use the solc-js 0.8.20 pinned in package.json, no compiler download
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async () => ({
  compilerPath: require.resolve("solc/soljson.js"), isSolcJs: true, version: "0.8.20", longVersion: require("solc").version() }));
module.exports = {
  solidity: { version: "0.8.20", settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "shanghai" } },
  networks: { hardhat: { chainId: 1337, hardfork: "prague", blockGasLimit: 60000000, allowUnlimitedContractSize: false,
    accounts: { count: Number(process.env.ACCOUNTS || 60) } } },
  mocha: { timeout: 60000 },
};
