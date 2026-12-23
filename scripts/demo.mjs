// Live demo across both chains. GenLayer Studio: OfficialAddress reads the demo project's pages, PoolGate lists and
// delists its token. Base Sepolia: two attestors sign each order after reading it from GenLayer and it goes to
// OfficialRegistry (a LIST waits 30 minutes and settles only with the confirmation of attestor 3; a DELIST applies at
// once). On the way the forgery the v1 review found (a LIST for an unlisted token with its matching symbol and a future
// expiry) is tried by one key (refused) and by two compromised attestors while the third stays silent: it cannot be
// settled after the delay, and a late veto frees its number. Uniswap v4's own PoolManager
// and test routers create, fill and trade a pool through OfficialPoolHook. Resumable: finished steps are kept in
// docs/demo-run.json and skipped on the next run.
//
//   node scripts/demo.mjs
//
// Refusals on Base are shown twice: decoded from a simulation, and as a real reverted transaction on Basescan.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { createAccount } from "genlayer-js";
import { decodeErrorResult, maxUint256, parseEther } from "viem";
import { client, fund, log, read, setContract, sleep, write } from "./studio.mjs";
import { artifact, deployments, keys, pub, send, wallet, EXPLORER, LIQUIDITY_ROUTER, POOL_MANAGER, SWAP_ROUTER } from "./base.mjs";
import { privateKeyToAccount } from "viem/accounts";
import { attestationOf, canonicalOf, confirmationOf, KIND, sha256hex } from "./attest.mjs";
import { baseOrder, registryAbi, settleAll, submitAll } from "./relay.mjs";
import { watchOnce } from "./watch.mjs";

const d = deployments();
const READER = d.official_address;
const GATE = d.gate;
const SITE = "lumen-garden-bars26.vercel.app";
const PAGE = (p) => `https://${SITE}/${p}`;
const LUMEN = d.lumen;
const IMPOSTOR = d.impostor;

const scout = client(createAccount(keys.scout.key));
const OUT = new URL("../docs/demo-run.json", import.meta.url);
mkdirSync(new URL("../docs/", import.meta.url), { recursive: true });
const run = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { deployments: d, site: SITE, steps: [] };
const save = () => writeFileSync(OUT, JSON.stringify(run, null, 2));

const base = [];
async function step(name, fn) {
  if (run.steps.some((s) => s.name === name)) return console.log(`skip ${name} (done)`);
  console.log(`\n== ${name}`);
  const before = log.length;
  base.length = 0;
  const note = await fn();
  console.log("  ->", typeof note === "string" ? note : JSON.stringify(note));
  run.steps.push({ name, at: new Date().toISOString(), note: note ?? null, genlayer: log.slice(before), base: [...base] });
  save();
}

// --- GenLayer side -------------------------------------------------------------------------------------------------

const check = async (page) => {
  setContract(READER);
  await write(scout, "scout", "check", [SITE, LUMEN, PAGE(page)]);
  const c = JSON.parse(await read(scout, "get_claim", [SITE, LUMEN]));
  return `${c.status} (last reading: ${c.role || "-"}, ${c.reason})`;
};
const gate = (fn, args, opts) => {
  setContract(GATE);
  return write(scout, "scout", fn, args, 0n, opts);
};
async function gap() {
  setContract(READER);
  const c = JSON.parse(await read(scout, "get_claim", [SITE, LUMEN]));
  if (!c) return;
  const wait = Date.parse(`${c.checked_at}Z`) + 10 * 60_000 + 20_000 - Date.now();
  if (wait > 0) {
    console.log(`  waiting ${Math.ceil(wait / 1000)} s for OfficialAddress's ten-minute gap`);
    await sleep(wait);
  }
}
const relay = async () => {
  const rows = await submitAll();
  for (const r of rows) base.push({ what: `submit(${r.seq}, ${r.kind}) signed by attestors 1 + 2 -> ${r.state}`, tx: r.base_tx, ok: true,
    same: r.same, ...(r.state === "queued" ? { ready_at: new Date(r.ready_at * 1000).toISOString() } : {}), ...(r.refused ? { refused: r.refused } : {}) });
  return rows.map((r) => ({ seq: r.seq, kind: r.kind, state: r.state, same_hash: r.same }));
};
const settle = async () => {
  const rows = await settleAll();
  for (const r of rows) base.push({ what: `settle(${r.seq}, ${r.kind}) -> ${r.state}`, tx: r.base_tx, ok: r.state === "applied", ...(r.refused ? { refused: r.refused } : {}) });
  return rows.map((r) => ({ seq: r.seq, kind: r.kind, state: r.state }));
};

/** The v1 review's forgery: a LIST of the impostor, its matching symbol, a future expiry. PoolGate never issued it. */
async function forged() {
  const seq = Number(await pub.readContract({ address: d.registry, abi: registryAbi, functionName: "nextSeq" }));
  const o = { seq, token: IMPOSTOR, kind: "LIST", expires: Math.floor(Date.now() / 1000) + 30 * 86400, site: SITE, symbol: "LUMEN" };
  const hash = sha256hex(canonicalOf(o));
  const sign = (who) => privateKeyToAccount(keys[who].key).signMessage({ message: { raw: attestationOf(d.registry, hash) } });
  const args = async (signers) => [BigInt(seq), o.token, KIND.LIST, BigInt(o.expires), o.site, o.symbol, await Promise.all(signers.map(sign))];
  return { o, hash, args };
}

// --- Base side -----------------------------------------------------------------------------------------------------

const A = {
  manager: artifact("PoolManager").abi,
  swap: artifact("PoolSwapTest").abi,
  liq: artifact("PoolModifyLiquidityTest").abi,
  token: artifact("DemoToken").abi,
  hook: artifact("OfficialPoolHook").abi,
  registry: artifact("OfficialRegistry").abi,
};
// PoolManager wraps a hook's revert in CustomRevert.WrappedError, a library error its ABI does not list.
const WRAPPED = { type: "error", name: "WrappedError", inputs: [{ name: "target", type: "address" }, { name: "selector", type: "bytes4" },
  { name: "reason", type: "bytes" }, { name: "details", type: "bytes" }] };
const ALL_ERRORS = [WRAPPED, ...A.manager, ...A.hook, ...A.swap, ...A.liq, ...A.registry].filter((x) => x.type === "error");
const MIN_PRICE_LIMIT = 4295128739n + 1n;
const MAX_PRICE_LIMIT = 1461446703485210103287273052203988822378723970342n - 1n;
const SQRT_PRICE = 100n * 2n ** 96n; // 1 ETH = 10,000 LUMEN
const L = 10n ** 17n; // full-range liquidity: about 0.001 ETH and 10 LUMEN
const key = (token) => ({ currency0: "0x0000000000000000000000000000000000000000", currency1: token, fee: 3000, tickSpacing: 60, hooks: d.hook });
const FULL = { tickLower: -887220, tickUpper: 887220, salt: "0x" + "0".repeat(64) };
const SETTINGS = { takeClaims: false, settleUsingBurn: false };

function why(err) {
  let data;
  err?.walk?.((e) => { if (typeof e?.data === "string" && e.data.startsWith("0x")) data = e.data; return false; });
  data ??= err?.cause?.data ?? err?.data;
  if (typeof data !== "string") return String(err?.shortMessage || err?.message || err).slice(0, 160);
  try {
    const e = decodeErrorResult({ abi: ALL_ERRORS, data });
    if (e.errorName === "WrappedError") {
      const inner = decodeErrorResult({ abi: ALL_ERRORS, data: e.args[2] });
      return `${inner.errorName}(${inner.args?.join(", ") ?? ""}) from the hook`;
    }
    return `${e.errorName}(${e.args?.join(", ") ?? ""})`;
  } catch {
    return data.slice(0, 74);
  }
}

/** A Base call from `who`: sent when it simulates fine; when it would revert, the reason is decoded and the transaction
 * is still sent with a fixed gas limit, so the refusal is on Basescan too. */
async function act(who, what, req, { expectRevert = false } = {}) {
  const account = wallet(who).account;
  let reason = "";
  try {
    await pub.simulateContract({ ...req, account });
  } catch (err) {
    reason = why(err);
  }
  if (reason && !expectRevert) throw new Error(`${what} would revert: ${reason}`);
  if (!reason && expectRevert) throw new Error(`${what} was expected to revert`);
  const r = await send(who, reason ? { ...req, gas: 600_000n } : req, { allowRevert: expectRevert });
  const row = { what, who, tx: r.transactionHash, ok: r.status === "success", ...(reason ? { reverted: reason } : {}) };
  base.push(row);
  console.log(`  base ${who.padEnd(8)} ${what.padEnd(44)} ${row.ok ? "OK      " : "REVERTED"} ${EXPLORER}/tx/${r.transactionHash}${reason ? `  (${reason})` : ""}`);
  return row;
}
const initialize = (token, opts) => act("trader", `initialize ETH/${token === LUMEN ? "LUMEN" : "impostor LUMEN"} pool`, {
  address: POOL_MANAGER, abi: A.manager, functionName: "initialize", args: [key(token), SQRT_PRICE] }, opts);
const liquidity = (delta, value, opts) => act("trader", `${delta > 0n ? "add" : "remove"} liquidity`, {
  address: LIQUIDITY_ROUTER, abi: A.liq, functionName: "modifyLiquidity", args: [key(LUMEN), { ...FULL, liquidityDelta: delta }, "0x"], value }, opts);
const buy = (eth, opts) => act("trader", `buy LUMEN for ${eth} ETH`, {
  address: SWAP_ROUTER, abi: A.swap, functionName: "swap", value: parseEther(eth),
  args: [key(LUMEN), { zeroForOne: true, amountSpecified: -parseEther(eth), sqrtPriceLimitX96: MIN_PRICE_LIMIT }, SETTINGS, "0x"] }, opts);
const sell = (lumen, opts) => act("trader", `sell ${lumen} LUMEN`, {
  address: SWAP_ROUTER, abi: A.swap, functionName: "swap",
  args: [key(LUMEN), { zeroForOne: false, amountSpecified: -parseEther(lumen), sqrtPriceLimitX96: MAX_PRICE_LIMIT }, SETTINGS, "0x"] }, opts);
const canCreate = async (token) =>
  (await pub.readContract({ address: d.hook, abi: A.hook, functionName: "canCreate", args: ["0x0000000000000000000000000000000000000000", token] })) || "allowed";

// --- the run -------------------------------------------------------------------------------------------------------

await fund(keys.scout.address, 5n);
await sleep(3000);

await step("OfficialAddress: the Lumen Garden token page presents LUMEN as the site's own", () => check("token.html"));

await step("PoolGate: the impostor (same name and symbol) has no claim, so it cannot be listed", async () =>
  (await gate("vouch", [IMPOSTOR, SITE], { expectError: true })).refused);

await step("Base: a pool for the impostor is refused by the hook", async () => {
  const r = await initialize(IMPOSTOR, { expectRevert: true });
  return `canCreate: ${await canCreate(IMPOSTOR)}; initialize reverted with ${r.reverted}`;
});

await step("PoolGate: validators read LUMEN from Base and the site's passage, and list it", async () => {
  const row = await gate("vouch", [LUMEN, SITE]);
  setContract(GATE);
  return { order: row.returned, listing: JSON.parse(await read(scout, "get_listing", [LUMEN])) };
});

await step("Base: attestors 1 and 2 read order 0 (LIST) on GenLayer, sign it, and queue it for 30 minutes", async () => relay());

await step("Forgery 1: one key alone submits a LIST of the impostor (the v1 review's case)", async () => {
  const f = await forged();
  const r = await act("relayer", "submit forged LIST, one signature", { address: d.registry, abi: A.registry, functionName: "submit", args: await f.args(["attestor1"]) }, { expectRevert: true });
  return `${r.reverted}; the impostor stays unlisted`;
});

await step("Forgery 2: attestors 1 and 2, compromised, queue that LIST", async () => {
  const f = await forged();
  await act("relayer", "submit forged LIST, attestors 1 + 2", { address: d.registry, abi: A.registry, functionName: "submit", args: await f.args(["attestor1", "attestor2"]) });
  run.forged = { seq: f.o.seq, hash: f.hash, o: f.o };
  const b = await baseOrder(d, f.o.seq);
  return `order ${f.o.seq} ${b.state}, ready ${new Date(b.readyAt * 1000).toISOString()}; tradable: ${await pub.readContract({ address: d.registry, abi: A.registry, functionName: "tradable", args: [IMPOSTOR] })}`;
});

await step("After the delay attestor 3 confirms order 0 (LIST LUMEN) and it is settled: same hash on both chains", async () => settle());

await step("Attestor 3 has said nothing about the forged LIST: after the delay it still cannot be settled", async () => {
  const { seq, o, hash } = run.forged;
  const b = await baseOrder(d, seq);
  if (b.state !== "queued") throw new Error(`the forged LIST is ${b.state}`);
  for (;;) {
    const left = b.readyAt - Number((await pub.getBlock()).timestamp);
    if (left < 0) break;
    await sleep((left + 2) * 1000);
  }
  const fields = [BigInt(seq), o.token, KIND.LIST, BigInt(o.expires), o.site, o.symbol];
  const own = await privateKeyToAccount(keys.attestor1.key).signMessage({ message: { raw: confirmationOf(d.registry, hash) } });
  const settleForged = (what, confirmed) =>
    act("relayer", what, { address: d.registry, abi: A.registry, functionName: "settle", args: [...fields, confirmed] }, { expectRevert: true });
  const none = await settleForged("settle forged LIST, no confirmation", "0x");
  const self = await settleForged("settle forged LIST, confirmed by attestor 1, which queued it", own);
  const tradable = await pub.readContract({ address: d.registry, abi: A.registry, functionName: "tradable", args: [IMPOSTOR] });
  if (tradable) throw new Error("the impostor is tradable");
  const pool = await initialize(IMPOSTOR, { expectRevert: true });
  return `${none.reverted}; ${self.reverted}; impostor tradable: ${tradable}; its pool: ${pool.reverted}`;
});

await step("Attestor 3 comes back, compares with GenLayer, and vetoes the forged LIST, long after its delay", async () => {
  const rows = await watchOnce({ who: "attestor3" });
  for (const r of rows) base.push({ what: `veto(${r.seq}) by attestor 3: ${r.reason}`, tx: r.veto_tx, ok: true });
  const b = await baseOrder(d, run.forged.seq);
  if (b.state !== "vetoed") throw new Error("the forged LIST was not vetoed");
  return `order ${run.forged.seq}: vetoed (${b.vetoReason})`;
});

await step("Base: the ETH/LUMEN pool is created and filled through the hook", async () => {
  await act("deployer", "send 1,000 LUMEN to the trader", { address: LUMEN, abi: A.token, functionName: "transfer", args: [keys.trader.address, parseEther("1000")] });
  for (const spender of [LIQUIDITY_ROUTER, SWAP_ROUTER]) {
    await act("trader", `approve ${spender === SWAP_ROUTER ? "swap" : "liquidity"} router`, { address: LUMEN, abi: A.token, functionName: "approve", args: [spender, maxUint256] });
  }
  await initialize(LUMEN);
  await liquidity(L, parseEther("0.0012"));
  return `canCreate: ${await canCreate(LUMEN)}`;
});

await step("Base: buying LUMEN works while it is listed", async () => {
  await buy("0.00002");
  await sell("0.1");
  return "bought and sold";
});

await step("OfficialAddress: the site's security notice warns about LUMEN, which ends the claim", async () => {
  await gap();
  return check("notice.html");
});

await step("PoolGate: recheck delists LUMEN (plain code over OfficialAddress's record)", async () => {
  const row = await gate("recheck", [LUMEN]);
  return row.returned;
});

await step("Base: order 1 (DELIST), signed by attestors 1 and 2, applies at once (in the vetoed number)", async () => relay());

await step("Base: buying LUMEN and adding liquidity are now refused; selling and leaving stay open", async () => {
  await buy("0.00002", { expectRevert: true });
  await liquidity(L / 10n, parseEther("0.0002"), { expectRevert: true });
  await sell("0.1");
  await liquidity(-L / 2n, 0n);
  return `canCreate: ${await canCreate(LUMEN)}`;
});

await step("PoolGate: a fresh vouch is refused while the site's claim stays ended", async () =>
  (await gate("vouch", [LUMEN, SITE], { expectError: true })).refused);

await step("both chains: every order hashes the same text", async () => {
  setContract(GATE);
  const feed = JSON.parse(await read(scout, "list_orders", [0, 25]));
  const abi = artifact("OfficialRegistry").abi;
  const rows = [];
  for (const o of feed.orders) {
    const h = await pub.readContract({ address: d.registry, abi, functionName: "orderHash", args: [BigInt(o.seq)] });
    rows.push({ seq: o.seq, kind: o.kind, genlayer: o.hash, base: h, same: h.toLowerCase() === o.hash.toLowerCase() });
  }
  if (!rows.every((r) => r.same)) throw new Error("hash mismatch");
  return rows;
});

setContract(GATE);
run.stats = JSON.parse(await read(scout, "stats"));
save();
console.log("\nstats", JSON.stringify(run.stats));
