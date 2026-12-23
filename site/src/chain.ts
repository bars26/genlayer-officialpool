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

/**
 * Why Base's listing of a token is not backed by GenLayer, or "" when it is: the last order OfficialRegistry applied to
 * the token must be the same number, token and sha256 on PoolGate, and what the registry holds must be what it says.
 */
export async function unbacked(token: string, l: OnBase): Promise<string> {
  if (l.status === "NONE") return "";
  const [feed, b] = await Promise.all([gateOrders(l.seq), baseOrder(l.seq)]);
  const o = (feed.orders as any[])[0];
  if (!o || Number(o.seq) !== l.seq) return `PoolGate has no order #${l.seq}`;
  if (String(o.hash).toLowerCase() !== b.hash.toLowerCase()) return `PoolGate recorded another order #${l.seq}`;
  if (String(o.token).toLowerCase() !== token.toLowerCase() || Number(o.expires) !== l.expires || (o.kind === "DELIST") !== (l.status === "DELISTED"))
    return `the registry's listing is not what order #${l.seq} says`;
  return "";
}

export async function nextSeq(): Promise<number> {
  return Number(await base.readContract({ address: REGISTRY, abi: registryAbi, functionName: "nextSeq" }));
}

export type BaseOrder = { hash: string; state: "none" | "queued" | "applied" | "refused" | "vetoed"; readyAt: number; refused: string; vetoReason: string };

export async function baseOrder(seq: number): Promise<BaseOrder> {
  const r = (functionName: string) =>
    base.readContract({ address: REGISTRY, abi: registryAbi, functionName, args: [BigInt(seq)] }) as Promise<any>;
  const [hash, state, readyAt, refused, vetoReason] = await Promise.all([r("orderHash"), r("state"), r("readyAt"), r("refused"), r("vetoReason")]);
  const states = ["none", "queued", "applied", "refused", "vetoed"] as const;
  return { hash, state: states[Number(state)], readyAt: Number(readyAt), refused, vetoReason };
}

/** What the orders table shows for an order: Base's state, and whether Base holds the hash GenLayer recorded. */
export function standing(genlayerHash: string, b: BaseOrder | null): { kind: "ok" | "bad" | "wait"; text: string } {
  if (!b || b.state === "none") return { kind: "wait", text: "waiting for the attestors" };
  if (b.state === "vetoed") return { kind: "wait", text: `vetoed on Base (${b.vetoReason}); to be submitted again` };
  if (b.hash.toLowerCase() !== genlayerHash.toLowerCase()) return { kind: "bad", text: "Base holds a different hash" };
  if (b.state === "queued") {
    const at = new Date(b.readyAt * 1000).toISOString().slice(11, 16);
    return { kind: "wait", text: `same hash · queued, can settle after ${at} UTC once attestor 3 confirms it` };
  }
  if (b.state === "refused") return { kind: "bad", text: `same hash · refused on Base: ${b.refused}` };
  return { kind: "ok", text: "same hash, applied" };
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
