import assert from "node:assert/strict";
import test from "node:test";
import { sha256, toBytes } from "viem";
import { decide, type Order } from "../api/confirm.ts";

const LUMEN = "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", IMPOSTOR = "0x2148009ac1e3e55c60c0e01ef98810607f1dabaf";
function order(seq: number, token: string, kind = "LIST", expires = 2000000000): Order {
  const o = { seq, token, kind, expires, site: "lumen.example.org", symbol: "LUMEN" };
  return { ...o, hash: sha256(toBytes(`${seq}|${token}|${kind}|${expires}|${o.site}|${o.symbol}`)) };
}
const READY = 1000, BEFORE = 999;
const genuine = order(3, LUMEN), forged = order(3, IMPOSTOR);

test("confirms only the same order, after the delay and final on GenLayer", () => {
  assert.equal(decide(3, genuine.hash, genuine, genuine, READY, READY).act, "confirm");
});
test("the token's letter case does not matter: Base and GenLayer hash the lower-case address", () => {
  const upper = { ...genuine, token: `0x${LUMEN.slice(2).toUpperCase()}` };
  assert.equal(decide(3, genuine.hash, upper, upper, READY, READY).act, "confirm");
});
test("no signature exists before the delay is over, even for a genuine final order", () => {
  assert.deepEqual(decide(3, genuine.hash, genuine, genuine, BEFORE, READY), { act: "wait", why: "the delay is not over" });
});
test("accepted but not final: neither confirmed nor vetoed", () => {
  assert.deepEqual(decide(3, genuine.hash, genuine, null, READY, READY), { act: "wait", why: "not final on GenLayer yet" });
  assert.equal(decide(3, genuine.hash, genuine, order(3, LUMEN, "REFRESH"), READY, READY).act, "wait");
});
test("a listing overturned on appeal after it was queued is vetoed", () => {
  assert.equal(decide(3, genuine.hash, null, null, READY, READY).act, "veto");
  const delist = order(3, LUMEN, "DELIST", 0);
  assert.equal(decide(3, genuine.hash, delist, delist, READY, READY).act, "veto");
});
test("a forged listing is vetoed, before and after the delay", () => {
  for (const now of [BEFORE, READY]) {
    assert.equal(decide(3, forged.hash, null, null, now, READY).act, "veto");
    assert.equal(decide(3, forged.hash, genuine, genuine, now, READY).act, "veto");
  }
});
test("a longer expiry than PoolGate gave is vetoed", () => {
  assert.equal(decide(3, order(3, LUMEN, "LIST", 2100000000).hash, genuine, genuine, READY, READY).act, "veto");
});
test("an order whose fields do not hash to its stored hash is not confirmed", () => {
  const bent = { ...genuine, token: IMPOSTOR };
  assert.equal(decide(3, genuine.hash, bent, bent, READY, READY).act, "veto");
  assert.equal(decide(3, genuine.hash, genuine, bent, READY, READY).act, "wait");
});
