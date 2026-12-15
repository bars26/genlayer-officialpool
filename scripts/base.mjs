// Base Sepolia helpers for the demo scripts: clients for the demo keys, the deployed addresses, forge artifacts.

import { readFileSync, writeFileSync, existsSync } from "fs";
import { homedir } from "os";
import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

export const BASE_RPC = "https://sepolia.base.org";
export const EXPLORER = "https://sepolia.basescan.org";
export const POOL_MANAGER = "0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408";
export const SWAP_ROUTER = "0x8b5bcc363dde2614281ad875bad385e0a785d3b9"; // Uniswap's PoolSwapTest on Base Sepolia
export const LIQUIDITY_ROUTER = "0x37429cd17cb1454c34e7f50b09725202fd533039"; // PoolModifyLiquidityTest
export const CREATE2_PROXY = "0x4e59b44847b379578588920cA78FbF26c0B4956C";
export const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e"; // Circle's USDC on Base Sepolia: the base asset

const KEYS = `${homedir()}/.config/genlayer-demos/officialpool-keys.json`;
// Demo keys live outside the repository; the scheduled watcher has only its own key (WATCHER_KEY) and no file.
export const keys = existsSync(KEYS) ? JSON.parse(readFileSync(KEYS, "utf8")) : {};

export const pub = createPublicClient({ chain: baseSepolia, transport: http(BASE_RPC) });
export const wallet = (who) =>
  createWalletClient({ chain: baseSepolia, transport: http(BASE_RPC), account: privateKeyToAccount(who.startsWith?.("0x") ? who : keys[who].key) });

const DEPLOYMENTS = new URL("../deployments.json", import.meta.url);
export const deployments = () => (existsSync(DEPLOYMENTS) ? JSON.parse(readFileSync(DEPLOYMENTS, "utf8")) : {});
export function saveDeployment(patch) {
  const d = { ...deployments(), ...patch };
  writeFileSync(DEPLOYMENTS, JSON.stringify(d, null, 2) + "\n");
  return d;
}

export function artifact(name) {
  const a = JSON.parse(readFileSync(new URL(`../evm/out/${name}.sol/${name}.json`, import.meta.url), "utf8"));
  return { abi: a.abi, bytecode: a.bytecode.object };
}

/** Send, wait, and return the receipt; a reverted transaction throws unless `allowRevert`. */
export async function send(who, request, { allowRevert = false } = {}) {
  const w = wallet(who);
  const hash = await w.writeContract({ ...request, account: w.account });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" && !allowRevert) throw new Error(`${request.functionName} reverted: ${hash}`);
  return receipt;
}
