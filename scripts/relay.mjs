// Carries PoolGate's orders from GenLayer Studio to OfficialRegistry on Base Sepolia:
//   1. submit: each new order (and each vetoed number again) with signatures from two attestors that each read it from
//      GenLayer (scripts/attest.mjs). A DELIST applies at once; a LIST or REFRESH is queued for the delay.
//   2. settle: each queued order whose delay is over, with the fields PoolGate recorded and the confirmation of
//      attestor 3, which reads GenLayer again before it signs.
// The submitting key only pays gas: OfficialRegistry checks the signatures and the hashes.
//
//   node scripts/relay.mjs

import { deployments, keys, pub, send } from "./base.mjs";
import { attest, confirm, genlayerOrder, KIND, mismatch, studio } from "./attest.mjs";

const STATE = ["none", "queued", "applied", "refused", "vetoed"];
const SIGNERS = ["attestor1", "attestor2"];
const CONFIRMER = "attestor3";

// Only what the scripts need, so the watcher runs without the Foundry build.
export const registryAbi = [
  { type: "function", name: "nextSeq", stateMutability: "view", inputs: [], outputs: [{ type: "uint64" }] },
  ...Object.entries({ orderHash: "bytes32", state: "uint8", readyAt: "uint64", refused: "string", vetoReason: "string" }).map(([name, t]) => ({
    type: "function", name, stateMutability: "view", inputs: [{ type: "uint64" }], outputs: [{ type: t }] })),
  { type: "function", name: "submit", stateMutability: "nonpayable", inputs: [{ type: "uint64" }, { type: "address" }, { type: "uint8" },
    { type: "uint64" }, { type: "string" }, { type: "string" }, { type: "bytes[]" }], outputs: [{ type: "bytes32" }] },
  { type: "function", name: "settle", stateMutability: "nonpayable", inputs: [{ type: "uint64" }, { type: "address" }, { type: "uint8" },
    { type: "uint64" }, { type: "string" }, { type: "string" }, { type: "bytes" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "veto", stateMutability: "nonpayable", inputs: [{ type: "uint64" }, { type: "string" }], outputs: [] },
];
const abi = registryAbi;

export async function baseOrder(d, seq) {
  const [hash, state, readyAt, refused, vetoReason] = await Promise.all(
    ["orderHash", "state", "readyAt", "refused", "vetoReason"].map((fn) =>
      pub.readContract({ address: d.registry, abi, functionName: fn, args: [BigInt(seq)] })),
  );
  return { seq, hash, state: STATE[Number(state)], readyAt: Number(readyAt), refused, vetoReason };
}

async function submitOne(d, gl, seq, quiet) {
  const signed = [];
  for (const who of SIGNERS) signed.push(await attest({ key: keys[who].key, gl, gate: d.gate, registry: d.registry, seq }));
  const o = signed[0].order;
  const r = await send("relayer", {
    address: d.registry, abi, functionName: "submit",
    args: [BigInt(seq), o.token, KIND[o.kind], BigInt(o.expires), o.site, o.symbol, signed.map((s) => s.signature)],
  });
  const b = await baseOrder(d, seq);
  if (!quiet) console.log(`submitted order ${seq} ${o.kind} ${o.token} -> ${b.state}${b.state === "queued" ? `, ready ${new Date(b.readyAt * 1000).toISOString()}` : ""}${b.refused ? `: ${b.refused}` : ""} (${r.transactionHash})`);
  return { seq, kind: o.kind, token: o.token, base_tx: r.transactionHash, state: b.state, ready_at: b.readyAt, refused: b.refused,
           genlayer_hash: o.hash, base_hash: b.hash, same: b.hash.toLowerCase() === o.hash.toLowerCase() };
}

/** Submits every order PoolGate has that Base has not, and every vetoed number again. */
export async function submitAll({ quiet = false } = {}) {
  const d = deployments();
  const gl = studio();
  const done = [];
  const next = Number(await pub.readContract({ address: d.registry, abi, functionName: "nextSeq" }));
  for (let seq = 0; seq < next; seq++) {
    if ((await baseOrder(d, seq)).state === "vetoed" && (await genlayerOrder(gl, d.gate, seq))) done.push(await submitOne(d, gl, seq, quiet));
  }
  for (let seq = next; await genlayerOrder(gl, d.gate, seq); seq++) done.push(await submitOne(d, gl, seq, quiet));
  return done;
}

/** Settles every queued order whose delay is over, with the fields PoolGate recorded and attestor 3's confirmation. */
export async function settleReady({ quiet = false } = {}) {
  const d = deployments();
  const gl = studio();
  const done = [];
  const next = Number(await pub.readContract({ address: d.registry, abi, functionName: "nextSeq" }));
  const now = Number((await pub.getBlock()).timestamp);
  for (let seq = 0; seq < next; seq++) {
    const b = await baseOrder(d, seq);
    if (b.state !== "queued" || b.readyAt > now) continue;
    const o = await genlayerOrder(gl, d.gate, seq);
    if (mismatch(o, seq, b.hash)) {
      if (!quiet) console.log(`order ${seq} on Base is not the order PoolGate recorded: not settling it`);
      continue;
    }
    const confirmed = await confirm({ key: keys[CONFIRMER].key, gl, gate: d.gate, registry: d.registry, seq, baseHash: b.hash });
    const r = await send("relayer", { address: d.registry, abi, functionName: "settle",
      args: [BigInt(seq), o.token, KIND[o.kind], BigInt(o.expires), o.site, o.symbol, confirmed] });
    const after = await baseOrder(d, seq);
    if (!quiet) console.log(`settled order ${seq} ${o.kind} -> ${after.state}${after.refused ? `: ${after.refused}` : ""} (${r.transactionHash})`);
    done.push({ seq, kind: o.kind, token: o.token, base_tx: r.transactionHash, state: after.state, refused: after.refused });
  }
  return done;
}

/** Waits until every queued order is ready, then settles them all. */
export async function settleAll({ quiet = false } = {}) {
  const d = deployments();
  const next = Number(await pub.readContract({ address: d.registry, abi, functionName: "nextSeq" }));
  let latest = 0;
  for (let seq = 0; seq < next; seq++) {
    const b = await baseOrder(d, seq);
    if (b.state === "queued") latest = Math.max(latest, b.readyAt);
  }
  for (;;) {
    const now = Number((await pub.getBlock()).timestamp);
    if (now >= latest) break;
    if (!quiet) console.log(`  waiting ${latest - now} s for the delay to end`);
    await new Promise((r) => setTimeout(r, Math.min(60, latest - now + 5) * 1000));
  }
  return settleReady({ quiet });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const s = await submitAll();
  const t = await settleReady();
  console.log(`${s.length} submitted, ${t.length} settled`);
}
