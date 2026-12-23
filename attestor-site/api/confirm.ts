// Attestor 3 of OfficialRegistry, on its own deployment with its own key (ATTESTOR3_KEY): the site that holds
// attestors 1 and 2 (site/api/relay.ts) cannot sign for it. For ?seq=N it reads order N from PoolGate on GenLayer and
// the order queued under that number on Base:
//   different                   -> { vetoed }: the queued order is vetoed, nothing is signed
//   same, delay not over        -> 409: nothing is signed, so no signature exists before the last look
//   same, not final on GenLayer -> 409: an accepted result can still be appealed, so it is not confirmed yet
//   same, delay over and final  -> { signature }: the confirmation OfficialRegistry.settle needs
// Anyone may call it: it takes only a number, and signs only what PoolGate recorded.

import { createPublicClient, createWalletClient, encodeAbiParameters, http, keccak256, sha256, toBytes, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { TransactionHashVariant } from "genlayer-js/types";

// Kept in sync with ../deployments.json.
const POOL_GATE = "0xF979D5668cF6EFB15872F7EA43c24E220BCBdaE1"; // GenLayer Studio
const REGISTRY = "0xa236a717d8b399949fe1ce58140011609621a664"; // Base Sepolia
const abi = [
  { type: "function", name: "orderHash", stateMutability: "view", inputs: [{ type: "uint64" }], outputs: [{ type: "bytes32" }] },
  { type: "function", name: "state", stateMutability: "view", inputs: [{ type: "uint64" }], outputs: [{ type: "uint8" }] },
  { type: "function", name: "readyAt", stateMutability: "view", inputs: [{ type: "uint64" }], outputs: [{ type: "uint64" }] },
  { type: "function", name: "veto", stateMutability: "nonpayable", inputs: [{ type: "uint64" }, { type: "string" }], outputs: [] },
] as const;
const QUEUED = 1;

export type Order = { seq: number; token: string; kind: string; expires: number; site: string; symbol: string; hash: string };

declare const process: { env: Record<string, string | undefined> };
export const config = { maxDuration: 60 };

const canonical = (o: Order) => `${o.seq}|${o.token.toLowerCase()}|${o.kind}|${o.expires}|${o.site}|${o.symbol}`;
const confirmation = (hash: Hex) => keccak256(encodeAbiParameters(
  [{ type: "string" }, { type: "uint256" }, { type: "address" }, { type: "bytes32" }], ["OfficialPool confirmation", 84532n, REGISTRY, hash]));

/**
 * What attestor 3 does with the order queued on Base as `queued`. `latest` is PoolGate's order of that number in
 * GenLayer's newest accepted state, `final` the same in its finalized state (null: not there).
 */
export function decide(seq: number, queued: string, latest: Order | null, final: Order | null, now: number, readyAt: number):
  { act: "veto" | "wait" | "confirm"; why: string } {
  const is = (o: Order) => o.hash.toLowerCase() === queued.toLowerCase() && sha256(toBytes(canonical(o))) === queued.toLowerCase();
  if (!latest) return { act: "veto", why: `PoolGate has no order ${seq}` };
  if (sha256(toBytes(canonical(latest))) !== latest.hash.toLowerCase()) return { act: "veto", why: `PoolGate's order ${seq} does not hash to its stored hash` };
  if (!is(latest)) return { act: "veto", why: `PoolGate recorded ${latest.hash} for order ${seq}` };
  if (now < readyAt) return { act: "wait", why: "the delay is not over" };
  if (!final || !is(final)) return { act: "wait", why: "not final on GenLayer yet" };
  return { act: "confirm", why: "" };
}

export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("seq") ?? "";
  if (!/^\d{1,9}$/.test(raw)) return Response.json({ error: "seq: an order number" }, { status: 400 });
  const key = process.env.ATTESTOR3_KEY;
  if (!key) return Response.json({ error: "Attestor 3 is not configured here." }, { status: 503 });
  const seq = Number(raw);
  try {
    const transport = http("https://sepolia.base.org");
    const base = createPublicClient({ chain: baseSepolia, transport });
    const account = privateKeyToAccount(key as Hex);
    const view = (functionName: "orderHash" | "state" | "readyAt") => base.readContract({ address: REGISTRY, abi, functionName, args: [BigInt(seq)] });
    const [queued, state, readyAt, block] = await Promise.all([view("orderHash"), view("state"), view("readyAt"), base.getBlock()]);
    if (Number(state) !== QUEUED) return Response.json({ seq, error: "not queued on Base" }, { status: 409 });

    const gl = createClient({ chain: studionet, endpoint: "https://studio.genlayer.com/api" });
    const read = async (transactionHashVariant: TransactionHashVariant): Promise<Order | null> => {
      const feed = JSON.parse(String(await gl.readContract({
        address: POOL_GATE, functionName: "list_orders", args: [BigInt(seq), 1n], transactionHashVariant })));
      // A read that fails throws: only a complete answer from PoolGate can confirm or veto.
      if (!Array.isArray(feed?.orders)) throw new Error("PoolGate gave no list of orders");
      return feed.orders[0] && Number(feed.orders[0].seq) === seq ? feed.orders[0] : null;
    };
    const [latest, final] = [await read(TransactionHashVariant.LATEST_NONFINAL), await read(TransactionHashVariant.LATEST_FINAL)];
    const { act, why } = decide(seq, String(queued), latest, final, Number(block.timestamp), Number(readyAt));
    if (act === "wait") return Response.json({ seq, hash: queued, error: why }, { status: 409 });
    if (act === "veto") {
      const wallet = createWalletClient({ chain: baseSepolia, transport, account });
      const tx = await wallet.writeContract({ address: REGISTRY, abi, functionName: "veto", args: [BigInt(seq), why] });
      return Response.json({ seq, hash: queued, vetoed: why, tx });
    }
    return Response.json({ seq, hash: queued, attestor: account.address, signature: await account.signMessage({ message: { raw: confirmation(queued as Hex) } }) });
  } catch (err: any) {
    return Response.json({ seq, error: String(err?.shortMessage || err?.message || err).slice(0, 200) }, { status: 502 });
  }
}
