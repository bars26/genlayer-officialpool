// Carries PoolGate's orders from GenLayer Studio to OfficialRegistry on Base Sepolia:
//   submit - each new order (and each vetoed number again), with signatures from attestors 1 and 2. Each attestor reads
//            the order from GenLayer and recomputes the sha256 of its canonical text before signing. A DELIST applies at
//            once; a LIST or REFRESH is queued for 30 minutes, when any one attestor can veto it.
//   settle - each queued order whose delay is over, with the fields PoolGate recorded.
//
// Anyone may trigger it (the site does after a vouch or a recheck). OfficialRegistry checks the signatures and hashes
// itself, so the submitting key (SUBMITTER_KEY, gas only) has no say. In this demo the two signing attestors
// (ATTESTOR1_KEY, ATTESTOR2_KEY) run here; attestor 3, the watcher that vetoes forged listings, runs elsewhere
// (scripts/watch.mjs and the repository's scheduled workflow). Independent operators would each run their own attestor.

import { createPublicClient, createWalletClient, encodeAbiParameters, http, keccak256, sha256, toBytes, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

// Self-contained on purpose (no imports from ../src): kept in sync with src/config.ts.
const POOL_GATE = "0x64938A24dd917714e3dC708Bea2C70f831F68771"; // GenLayer Studio
const REGISTRY = "0x617bf0ec836b34a17cd9f1306a53bcec5fe7a246"; // Base Sepolia
const STUDIO_RPC = "https://studio.genlayer.com/api";
const orderInputs = [{ name: "seq", type: "uint64" }, { name: "token", type: "address" }, { name: "kind", type: "uint8" },
  { name: "expires", type: "uint64" }, { name: "site", type: "string" }, { name: "symbol", type: "string" }] as const;
const abi = [
  { type: "function", name: "nextSeq", stateMutability: "view", inputs: [], outputs: [{ type: "uint64" }] },
  { type: "function", name: "orderHash", stateMutability: "view", inputs: [{ type: "uint64" }], outputs: [{ type: "bytes32" }] },
  { type: "function", name: "state", stateMutability: "view", inputs: [{ type: "uint64" }], outputs: [{ type: "uint8" }] },
  { type: "function", name: "readyAt", stateMutability: "view", inputs: [{ type: "uint64" }], outputs: [{ type: "uint64" }] },
  { type: "function", name: "submit", stateMutability: "nonpayable", inputs: [...orderInputs, { name: "signatures", type: "bytes[]" }], outputs: [{ type: "bytes32" }] },
  { type: "function", name: "settle", stateMutability: "nonpayable", inputs: orderInputs, outputs: [{ type: "bool" }] },
] as const;

type Order = { seq: number; token: Hex; kind: "LIST" | "REFRESH" | "DELIST"; expires: number; site: string; symbol: string; hash: string };
const KIND = { LIST: 1, REFRESH: 2, DELIST: 3 } as const;

declare const process: { env: Record<string, string | undefined> };
export const config = { maxDuration: 60 };
let last = 0;

const canonical = (o: Order) => `${o.seq}|${o.token.toLowerCase()}|${o.kind}|${o.expires}|${o.site}|${o.symbol}`;
const sha = (s: string) => sha256(toBytes(s));
const attestation = (hash: Hex) => keccak256(encodeAbiParameters(
  [{ type: "string" }, { type: "uint256" }, { type: "address" }, { type: "bytes32" }], ["OfficialPool order", 84532n, REGISTRY, hash]));

export async function POST() {
  const keys = [process.env.SUBMITTER_KEY, process.env.ATTESTOR1_KEY, process.env.ATTESTOR2_KEY];
  if (keys.some((k) => !k)) return Response.json({ error: "Attestors are not configured here." }, { status: 503 });
  if (Date.now() - last < 10_000) return Response.json({ skipped: "ran moments ago" });
  last = Date.now();

  const transport = http("https://sepolia.base.org");
  const base = createPublicClient({ chain: baseSepolia, transport });
  const wallet = createWalletClient({ chain: baseSepolia, transport, account: privateKeyToAccount(keys[0] as Hex) });
  const read = async (seq: number): Promise<Order | null> => {
    // Each attestor reads GenLayer itself.
    const gl = createClient({ chain: studionet, endpoint: STUDIO_RPC });
    const feed = JSON.parse(String(await gl.readContract({ address: POOL_GATE, functionName: "list_orders", args: [BigInt(seq), 1n] })));
    const o = feed.orders[0];
    return o && Number(o.seq) === seq ? o : null;
  };
  const attest = async (key: string, seq: number) => {
    const o = await read(seq);
    if (!o) throw new Error(`PoolGate has no order ${seq}`);
    const h = sha(canonical(o));
    if (h !== o.hash.toLowerCase()) throw new Error(`order ${seq} does not hash to PoolGate's stored hash`);
    return { o, h, sig: await privateKeyToAccount(key as Hex).signMessage({ message: { raw: attestation(h) } }) };
  };
  const view = (functionName: "orderHash" | "state" | "readyAt", seq: number) =>
    base.readContract({ address: REGISTRY, abi, functionName, args: [BigInt(seq)] });

  const done: { step: string; seq: number; tx?: string; error?: string }[] = [];
  const submit = async (seq: number) => {
    try {
      const [a, b] = [await attest(keys[1]!, seq), await attest(keys[2]!, seq)];
      const o = a.o;
      const tx = await wallet.writeContract({ address: REGISTRY, abi, functionName: "submit",
        args: [BigInt(seq), o.token, KIND[o.kind], BigInt(o.expires), o.site, o.symbol, [a.sig, b.sig]] });
      await base.waitForTransactionReceipt({ hash: tx });
      done.push({ step: o.kind === "DELIST" ? "applied" : "queued for 30 minutes", seq, tx });
    } catch (err: any) {
      done.push({ step: "submit", seq, error: String(err?.shortMessage || err?.message || err).slice(0, 200) });
    }
  };

  const next = Number(await base.readContract({ address: REGISTRY, abi, functionName: "nextSeq" }));
  const now = Number((await base.getBlock()).timestamp);
  // Settle ready orders and submit vetoed numbers again (newest 40).
  for (let seq = Math.max(0, next - 40); seq < next; seq++) {
    const st = Number(await view("state", seq));
    if (st === 4 && (await read(seq))) await submit(seq);
    if (st !== 1 || Number(await view("readyAt", seq)) > now) continue;
    const o = await read(seq);
    if (!o || sha(canonical(o)) !== String(await view("orderHash", seq)).toLowerCase()) {
      done.push({ step: "settle", seq, error: "the order on Base is not the order PoolGate recorded" });
      continue;
    }
    try {
      const tx = await wallet.writeContract({ address: REGISTRY, abi, functionName: "settle",
        args: [BigInt(seq), o.token, KIND[o.kind], BigInt(o.expires), o.site, o.symbol] });
      await base.waitForTransactionReceipt({ hash: tx });
      done.push({ step: "settled", seq, tx });
    } catch (err: any) {
      done.push({ step: "settle", seq, error: String(err?.shortMessage || err).slice(0, 200) });
    }
  }
  // Submit new orders.
  for (let seq = next; seq < next + 10 && (await read(seq)); seq++) await submit(seq);
  return Response.json({ registry: REGISTRY, done });
}
