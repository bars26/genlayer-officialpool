// Reads: PoolGate and OfficialAddress on GenLayer Studio, OfficialRegistry and OfficialPoolHook on Base Sepolia.

import { createPublicClient, http, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import registryAbi from "./registryAbi.json";
import hookAbi from "./hookAbi.json";
import { BASE_RPC, HOOK, OFFICIAL_ADDRESS, POOL_GATE, REGISTRY, STUDIO_RPC, ZERO } from "./config";

export const base = createPublicClient({ chain: baseSepolia, transport: http(BASE_RPC) });
const studio = createClient({ chain: studionet, endpoint: STUDIO_RPC });

async function view(address: string, functionName: string, args: unknown[]): Promise<any> {
  for (let i = 0; ; i++) {
    try {
      const raw = await studio.readContract({ address: address as Hex, functionName, args: args as any });
      return typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch (e) {
      if (i >= 4) throw e;
      await new Promise((r) => setTimeout(r, 2500 * (i + 1)));
    }
  }
}

export const gateListing = (token: string) => view(POOL_GATE, "get_listing", [token]);
export const gateTokens = () => view(POOL_GATE, "list_tokens", [0n, 25n]);
export const gateOrders = (start = 0) => view(POOL_GATE, "list_orders", [BigInt(start), 25n]);
export const gateStats = () => view(POOL_GATE, "stats", []);
export const claimOf = (site: string, token: string) => view(OFFICIAL_ADDRESS, "get_claim", [site, token]);

export type OnBase = { status: "NONE" | "LISTED" | "DELISTED"; expires: number; seq: number; site: string; symbol: string; tradable: boolean; canCreate: string };

export async function onBase(token: string): Promise<OnBase> {
  const [l, tradable, canCreate] = await Promise.all([
    base.readContract({ address: REGISTRY, abi: registryAbi, functionName: "listing", args: [token as Hex] }) as Promise<any>,
    base.readContract({ address: REGISTRY, abi: registryAbi, functionName: "tradable", args: [token as Hex] }) as Promise<boolean>,
    base.readContract({ address: HOOK, abi: hookAbi, functionName: "canCreate", args: [ZERO, token as Hex] }) as Promise<string>,
  ]);
  return { status: (["NONE", "LISTED", "DELISTED"] as const)[Number(l.status)], expires: Number(l.expires), seq: Number(l.seq),
           site: l.site, symbol: l.symbol, tradable, canCreate: canCreate || "" };
}

export async function nextSeq(): Promise<number> {
  return Number(await base.readContract({ address: REGISTRY, abi: registryAbi, functionName: "nextSeq" }));
}

export async function baseOrder(seq: number): Promise<{ hash: string; refused: string }> {
  const [hash, refused] = await Promise.all([
    base.readContract({ address: REGISTRY, abi: registryAbi, functionName: "orderHash", args: [BigInt(seq)] }) as Promise<string>,
    base.readContract({ address: REGISTRY, abi: registryAbi, functionName: "refused", args: [BigInt(seq)] }) as Promise<string>,
  ]);
  return { hash, refused };
}

export async function tokenMeta(token: string): Promise<{ name: string; symbol: string } | null> {
  const abi = [{ type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
               { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] }] as const;
  try {
    const [name, symbol] = await Promise.all([
      base.readContract({ address: token as Hex, abi, functionName: "name" }),
      base.readContract({ address: token as Hex, abi, functionName: "symbol" }),
    ]);
    return { name, symbol };
  } catch {
    return null;
  }
}
