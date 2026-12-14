// The relayer: copies PoolGate's orders from GenLayer Studio to OfficialRegistry on Base Sepolia, in order, each once,
// and checks that both chains hash the same text for every order.
//
//   node scripts/relay.mjs
//
// Anyone can run it; only the relayer key can apply orders, and the registry refuses any order out of sequence.

import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { artifact, deployments, pub, send } from "./base.mjs";

const KIND = { LIST: 1, REFRESH: 2, DELIST: 3 };

/** Studio answers "busy" now and then: retry reads a few times. */
async function studioRead(gl, req) {
  for (let i = 1; ; i++) {
    try {
      return await gl.readContract(req);
    } catch (err) {
      if (i >= 8 || !/busy|rate limit|fetch failed|50[234]|not valid JSON/i.test(String(err?.details || err?.message))) throw err;
      await new Promise((r) => setTimeout(r, 4000 * i));
    }
  }
}

export async function relayAll({ quiet = false } = {}) {
  const d = deployments();
  const { abi } = artifact("OfficialRegistry");
  const gl = createClient({ chain: studionet, endpoint: "https://studio.genlayer.com/api" });
  const done = [];
  for (;;) {
    const next = Number(await pub.readContract({ address: d.registry, abi, functionName: "nextSeq" }));
    const feed = JSON.parse(await studioRead(gl, { address: d.gate, functionName: "list_orders", args: [next, 25] }));
    if (!feed.orders.length) break;
    for (const o of feed.orders) {
      const r = await send("relayer", {
        address: d.registry, abi, functionName: "applyOrder",
        args: [BigInt(o.seq), o.token, KIND[o.kind], BigInt(o.expires), o.site, o.symbol],
      });
      const onBase = await pub.readContract({ address: d.registry, abi, functionName: "orderHash", args: [BigInt(o.seq)] });
      const refused = await pub.readContract({ address: d.registry, abi, functionName: "refused", args: [BigInt(o.seq)] });
      const row = { seq: o.seq, kind: o.kind, token: o.token, base_tx: r.transactionHash, genlayer_hash: o.hash, base_hash: onBase,
                    same: onBase.toLowerCase() === o.hash.toLowerCase(), refused };
      if (!quiet) console.log(`order ${o.seq} ${o.kind} ${o.token} -> Base ${r.transactionHash} hashes ${row.same ? "match" : "DIFFER"}${refused ? ` refused: ${refused}` : ""}`);
      if (!row.same) throw new Error(`order ${o.seq}: the two chains hash different text`);
      done.push(row);
    }
  }
  return done;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = await relayAll();
  console.log(rows.length ? `${rows.length} order(s) relayed` : "nothing to relay");
}
