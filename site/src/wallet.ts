// MetaMask writes: OfficialAddress.check and PoolGate.vouch / recheck on GenLayer Studio, PoolManager.initialize on
// Base Sepolia (through OfficialPoolHook), and the relay trigger.

import { createWalletClient, custom, decodeErrorResult, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import poolManagerAbi from "./poolManagerAbi.json";
import hookAbi from "./hookAbi.json";
import { base } from "./chain";
import { HOOK, OFFICIAL_ADDRESS, POOL_GATE, POOL_MANAGER, STUDIO_RPC, ZERO } from "./config";

declare global { interface Window { ethereum?: any } }

const BASE_HEX = "0x14a34"; // 84532
const STUDIO_HEX = "0xf22f"; // 61999

async function onChain(hex: string, add: any) {
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e: any) {
    if (e?.code !== 4902) throw e;
    await window.ethereum.request({ method: "wallet_addEthereumChain", params: [add] });
  }
}
const toBase = () => onChain(BASE_HEX, {
  chainId: BASE_HEX, chainName: "Base Sepolia", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: ["https://sepolia.base.org"], blockExplorerUrls: ["https://sepolia.basescan.org"] });
const toStudio = () => onChain(STUDIO_HEX, {
  chainId: STUDIO_HEX, chainName: "GenLayer Studio", nativeCurrency: { name: "GEN", symbol: "GEN", decimals: 18 },
  rpcUrls: [STUDIO_RPC], blockExplorerUrls: ["https://explorer-studio.genlayer.com"] });

export async function connect(): Promise<Hex> {
  if (!window.ethereum) throw new Error("MetaMask is not installed in this browser.");
  const [owner] = await window.ethereum.request({ method: "eth_requestAccounts" });
  return owner;
}

async function fundStudio(owner: string) {
  // Studio's test faucet: GEN for fees, no value.
  await fetch(STUDIO_RPC, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sim_fundAccount", params: [owner, 10 * 1e18] }) }).catch(() => {});
}

/** One GenLayer write from MetaMask; resolves with the returned JSON, or throws the contract's refusal. */
async function studioWrite(owner: Hex, address: string, functionName: string, args: unknown[], onStatus: (s: string) => void) {
  await toStudio();
  await fundStudio(owner);
  const c = createClient({ chain: studionet, account: owner as any });
  const est = await c.estimateTransactionFees({ leaderTimeunitsAllocation: 300n, validatorTimeunitsAllocation: 300n });
  onStatus("Approve the GenLayer transaction in MetaMask…");
  const hash = await c.writeContract({ address: address as Hex, functionName, args: args as any, value: 0n,
    fees: { distribution: est.distribution, feeValue: est.feeValue } } as any);
  onStatus("Validators are working on it (about a minute)…");
  const rc: any = await c.waitForTransactionReceipt({ hash: hash as any, status: "ACCEPTED" as any, retries: 200, interval: 5000 });
  const lr = rc?.consensus_data?.leader_receipt;
  const first = Array.isArray(lr) ? lr[0] : lr;
  const payload = first?.result?.payload;
  if (first?.execution_result !== "SUCCESS") throw new Error(typeof payload === "string" ? payload : "refused: see the transaction");
  let out: any = payload?.readable ?? payload;
  // `readable` is the returned string as a JSON literal, and that string is JSON itself: two layers.
  for (let i = 0; i < 2 && typeof out === "string"; i++) {
    try { out = JSON.parse(out); } catch { break; /* plain text */ }
  }
  return { hash: String(hash), out };
}

export const readPage = (owner: Hex, site: string, token: string, page: string, s: (x: string) => void) =>
  studioWrite(owner, OFFICIAL_ADDRESS, "check", [site, token, page], s);
export const vouch = (owner: Hex, token: string, site: string, s: (x: string) => void) =>
  studioWrite(owner, POOL_GATE, "vouch", [token, site], s);
export const recheck = (owner: Hex, token: string, s: (x: string) => void) =>
  studioWrite(owner, POOL_GATE, "recheck", [token], s);

export async function relay(): Promise<any> {
  const res = await fetch("/api/relay", { method: "POST" });
  return res.json();
}

const WRAPPED = { type: "error", name: "WrappedError", inputs: [{ name: "target", type: "address" }, { name: "selector", type: "bytes4" },
  { name: "reason", type: "bytes" }, { name: "details", type: "bytes" }] } as const;
const ERRORS = [WRAPPED, ...(hookAbi as any[]).filter((x) => x.type === "error"), ...(poolManagerAbi as any[]).filter((x) => x.type === "error")];

export function reason(err: any): string {
  let data: string | undefined;
  err?.walk?.((e: any) => { if (typeof e?.data === "string" && e.data.startsWith("0x")) data = e.data; return false; });
  if (!data) return err?.shortMessage || err?.message || String(err);
  try {
    const e: any = decodeErrorResult({ abi: ERRORS as any, data: data as Hex });
    if (e.errorName === "WrappedError") {
      const inner: any = decodeErrorResult({ abi: ERRORS as any, data: e.args[2] });
      return `the hook refused: ${inner.errorName}(${(inner.args ?? []).join(", ")})`;
    }
    return `${e.errorName}(${(e.args ?? []).join(", ")})`;
  } catch {
    return data.slice(0, 74);
  }
}

export const TIERS: Record<number, number> = { 500: 10, 3000: 60, 10000: 200 }; // fee -> tick spacing

/** Create an ETH/token pool on Uniswap v4 through the hook (1 ETH = 10,000 tokens to start). */
export async function createPool(owner: Hex, token: string, fee: number, onStatus: (s: string) => void) {
  await toBase();
  const key = { currency0: ZERO, currency1: token as Hex, fee, tickSpacing: TIERS[fee] ?? 60, hooks: HOOK };
  const args = [key, 100n * 2n ** 96n] as const;
  try {
    await base.simulateContract({ address: POOL_MANAGER, abi: poolManagerAbi as any, functionName: "initialize", args: args as any, account: owner });
  } catch (err) {
    throw new Error(reason(err));
  }
  onStatus("Approve the Base Sepolia transaction in MetaMask…");
  const w = createWalletClient({ account: owner, chain: baseSepolia, transport: custom(window.ethereum) });
  const hash = await w.writeContract({ address: POOL_MANAGER, abi: poolManagerAbi as any, functionName: "initialize", args: args as any });
  await base.waitForTransactionReceipt({ hash });
  return hash;
}
