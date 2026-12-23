// An attestor for OfficialRegistry on Base. It signs an order only after reading it from PoolGate on GenLayer and
// recomputing the sha256 of its canonical text: it never signs what PoolGate did not record.
//
//   node scripts/attest.mjs <seq> <attestor key name>     prints the signature
//
// OfficialRegistry accepts an order only with signatures from 2 of its 3 attestors; a LIST or REFRESH then waits out a
// delay and settles only with the confirmation of one that did not queue it (scripts/watch.mjs, attestor-site/).

import { createHash } from "crypto";
import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { encodeAbiParameters, keccak256 } from "viem";
import { privateKeyToAccount } from "viem/accounts";

export const CHAIN_ID = 84532; // Base Sepolia
export const KIND = { LIST: 1, REFRESH: 2, DELIST: 3 };

/** "seq|token|KIND|expires|site|symbol", as PoolGate and OfficialRegistry.canonical build it. */
export const canonicalOf = (o) => `${o.seq}|${o.token.toLowerCase()}|${o.kind}|${o.expires}|${o.site}|${o.symbol}`;
export const sha256hex = (s) => "0x" + createHash("sha256").update(s, "utf8").digest("hex");

/** OfficialRegistry.attestation(hash): what an attestor signs (EIP-191 personal_sign of these 32 bytes). */
export const attestationOf = (registry, hash, chainId = CHAIN_ID) =>
  keccak256(encodeAbiParameters(
    [{ type: "string" }, { type: "uint256" }, { type: "address" }, { type: "bytes32" }],
    ["OfficialPool order", BigInt(chainId), registry, hash],
  ));

/** OfficialRegistry.confirmation(hash): what an attestor that did not queue the order signs to let it settle. */
export const confirmationOf = (registry, hash, chainId = CHAIN_ID) =>
  keccak256(encodeAbiParameters(
    [{ type: "string" }, { type: "uint256" }, { type: "address" }, { type: "bytes32" }],
    ["OfficialPool confirmation", BigInt(chainId), registry, hash],
  ));

export const studio = () => createClient({ chain: studionet, endpoint: "https://studio.genlayer.com/api" });

/** Studio answers "busy" now and then: retry reads a few times. */
export async function studioRead(gl, req) {
  for (let i = 1; ; i++) {
    try {
      return await gl.readContract(req);
    } catch (err) {
      if (i >= 8 || !/busy|rate limit|fetch failed|50[234]|not valid JSON/i.test(String(err?.details || err?.message))) throw err;
      await new Promise((r) => setTimeout(r, 4000 * i));
    }
  }
}

/** PoolGate's order `seq` as GenLayer stores it, or null. */
export async function genlayerOrder(gl, gate, seq, { final = false } = {}) {
  // `final`: the finalized state, past any appeal.
  const feed = JSON.parse(await studioRead(gl, { address: gate, functionName: "list_orders", args: [seq, 1],
    transactionHashVariant: final ? "latest-final" : "latest-nonfinal" }));
  const o = feed.orders[0];
  return o && Number(o.seq) === Number(seq) ? o : null;
}

/** The order's hash, after checking that its fields hash to what PoolGate stored. */
export function verifiedHash(o) {
  const h = sha256hex(canonicalOf(o));
  if (h !== String(o.hash).toLowerCase()) throw new Error(`order ${o.seq}: its fields do not hash to PoolGate's ${o.hash}`);
  return h;
}

/** Reads order `seq` from GenLayer, checks it, and signs it with `key`. */
export async function attest({ key, gl = studio(), gate, registry, seq }) {
  const o = await genlayerOrder(gl, gate, seq);
  if (!o) throw new Error(`PoolGate has no order ${seq}`);
  const hash = verifiedHash(o);
  const signature = await privateKeyToAccount(key).signMessage({ message: { raw: attestationOf(registry, hash) } });
  return { order: o, hash, signature };
}

/** Why the order queued on Base as `baseHash` is not PoolGate's order `seq`, or "" when it is. */
export function mismatch(o, seq, baseHash) {
  if (!o) return `PoolGate has no order ${seq}`;
  if (sha256hex(canonicalOf(o)) !== String(o.hash).toLowerCase()) return `PoolGate's order ${seq} does not hash to its stored hash`;
  if (String(o.hash).toLowerCase() !== String(baseHash).toLowerCase()) return `PoolGate recorded ${o.hash} for order ${seq}`;
  return "";
}

/** Signs the confirmation of the order queued on Base as `baseHash`, only if PoolGate recorded exactly that order. */
export async function confirm({ key, gl = studio(), gate, registry, seq, baseHash }) {
  const why = mismatch(await genlayerOrder(gl, gate, seq, { final: true }), seq, baseHash);
  if (why) throw new Error(`not confirming: ${why}`);
  return privateKeyToAccount(key).signMessage({ message: { raw: confirmationOf(registry, baseHash) } });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { deployments, keys } = await import("./base.mjs");
  const d = deployments();
  const [seq, who = "attestor1"] = process.argv.slice(2);
  const r = await attest({ key: keys[who].key, gate: d.gate, registry: d.registry, seq: Number(seq) });
  console.log(JSON.stringify({ seq: Number(seq), attestor: keys[who].address, hash: r.hash, signature: r.signature }));
}
