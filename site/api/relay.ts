// The relayer: copies PoolGate's orders from GenLayer Studio to OfficialRegistry on Base Sepolia, in order, each once.
//
// Anyone may trigger it (the site does after a vouch or a recheck): it can only do what PoolGate's orders say, and
// OfficialRegistry refuses an order out of sequence, so the worst a caller can do is make it run early. The key is
// RELAYER_KEY (server only); the registry accepts orders from this one address.

import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import registryAbi from "../src/registryAbi.json";
import { POOL_GATE, REGISTRY, STUDIO_RPC } from "../src/config";

export const config = { maxDuration: 60 };

const KIND: Record<string, number> = { LIST: 1, REFRESH: 2, DELIST: 3 };
let last = 0;

export async function POST() {
  const key = process.env.RELAYER_KEY;
  if (!key) return Response.json({ error: "The relayer is not configured here." }, { status: 503 });
  if (Date.now() - last < 15_000) return Response.json({ skipped: "ran moments ago" });
  last = Date.now();

  const account = privateKeyToAccount(key as Hex);
  const transport = http("https://sepolia.base.org");
  const base = createPublicClient({ chain: baseSepolia, transport });
  const wallet = createWalletClient({ chain: baseSepolia, transport, account });
  const gl = createClient({ chain: studionet, endpoint: STUDIO_RPC });

  const done: { seq: number; kind: string; tx?: string; error?: string }[] = [];
  const next = Number(await base.readContract({ address: REGISTRY, abi: registryAbi, functionName: "nextSeq" }));
  const feed = JSON.parse(String(await gl.readContract({ address: POOL_GATE, functionName: "list_orders", args: [BigInt(next), 25n] })));
  for (const o of feed.orders) {
    try {
      const tx = await wallet.writeContract({ address: REGISTRY, abi: registryAbi, functionName: "applyOrder",
        args: [BigInt(o.seq), o.token, KIND[o.kind], BigInt(o.expires), o.site, o.symbol] });
      await base.waitForTransactionReceipt({ hash: tx });
      done.push({ seq: o.seq, kind: o.kind, tx });
    } catch (err: any) {
      done.push({ seq: o.seq, kind: o.kind, error: String(err?.shortMessage || err).slice(0, 200) });
      break; // the next order cannot land before this one
    }
  }
  return Response.json({ relayer: account.address, done });
}
