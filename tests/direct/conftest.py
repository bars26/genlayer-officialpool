"""Shared helpers for the direct-mode tests: Base Sepolia's JSON-RPC answers and OfficialAddress are stand-ins, and the
model answers what each test says."""

import json
import re
import sys

import pytest

GATE_PATH = "contracts/pool_gate.py"
NOW = "2026-12-14T12:00:00Z"
RPC = "https://sepolia.base.org"
SITE = "lumen.example.org"
TOKEN = "0x1a29Bc6838Ed205ed29546afd9318c3FA5A66868"
T = TOKEN.lower()
READER = "0x" + "aa" * 20
REGISTRY = "0x" + "bb" * 20
QUOTE = "Lumen Garden runs on Base. The only official $LUMEN token is " + T + ". Anything else using our name is not ours."


def word(v: int) -> str:
    return format(v, "064x")


def abi_str(s: str) -> str:
    b = s.encode()
    return "0x" + word(32) + word(len(b)) + (b.hex() + "0" * ((64 - len(b.hex()) % 64) % 64))


def rpc_answer(code="0x6080604052", name="Lumen", symbol="LUMEN", decimals=18, error=False):
    """The body of Base Sepolia's answer to PoolGate's batch: getCode, name(), symbol(), decimals()."""
    if error:
        return b"<html>502 Bad Gateway</html>"
    results = [code, abi_str(name), abi_str(symbol), "0x" + word(decimals)]
    return json.dumps([{"jsonrpc": "2.0", "id": i, "result": r} for i, r in enumerate(results)]).encode()


def at(vm, ts):
    vm.warp(ts)
    raw = getattr(sys.modules.get("genlayer.gl"), "message_raw", None)
    if isinstance(raw, dict):
        raw["datetime"] = ts


def serve(vm, answer="TOKEN", **token):
    vm.clear_mocks()
    vm.mock_web("^" + re.escape(RPC) + "$", {"method": "POST", "response": {"status": 200, "headers": {}, "body": rpc_answer(**token)}})
    vm.mock_llm(r"(?s).*", answer)


def claim(status="OFFICIAL", confirmed_at="2026-12-14T11:00:00", quote=QUOTE, title="Lumen Garden", reason="", site=SITE):
    return {"site": site, "address": T, "kind": "evm", "status": status, "role": "OFFICIAL" if status == "OFFICIAL" else "WARNING",
            "reason": reason or ("the site presents the address as its own" if status == "OFFICIAL" else "the site warns about this address"),
            "page_url": f"https://{site}/token", "official_page": f"https://{site}/token", "title": title, "quote": quote,
            "evidence": "ab" * 32, "text_chars": 2000, "checked_at": confirmed_at, "confirmed_at": confirmed_at,
            "n_readings": 1, "index": 0}


class FakeReader:
    """Stands in for OfficialAddress behind gl.get_contract_at: direct mode cannot call another contract."""

    def __init__(self):
        self.claims = {}

    def view(self):
        return self

    def get_claim(self, site, address):
        s = str(site).lower().removeprefix("www.")
        return json.dumps(self.claims.get((s, str(address).lower())))


class Gate:
    def __init__(self, vm, c, reader, who):
        self.vm, self.c, self.reader, self.who = vm, c, reader, who

    def set_claim(self, **kw):
        c = claim(**kw)
        self.reader.claims[(c["site"], T)] = c

    def vouch(self, token=TOKEN, site=SITE, answer="TOKEN", **rpc):
        serve(self.vm, answer=answer, **rpc)
        self.vm.sender = self.who
        return json.loads(self.c.vouch(token, site))

    def recheck(self, token=TOKEN):
        self.vm.clear_mocks()
        self.vm.sender = self.who
        return json.loads(self.c.recheck(token))

    def listing(self, token=TOKEN):
        return json.loads(self.c.get_listing(token))

    def orders(self, start=0, limit=25):
        return json.loads(self.c.list_orders(start, limit))


@pytest.fixture
def g(direct_vm, direct_deploy, direct_alice, monkeypatch):
    reader = FakeReader()
    at(direct_vm, NOW)
    direct_vm.sender = direct_alice
    c = direct_deploy(GATE_PATH, READER, REGISTRY)
    gl = sys.modules["genlayer.gl"] if "genlayer.gl" in sys.modules else sys.modules["genlayer"].gl
    monkeypatch.setattr(gl, "get_contract_at", lambda addr: reader, raising=False)
    return Gate(direct_vm, c, reader, direct_alice)


@pytest.fixture
def pure():
    """The contract's plain functions, run from its source without the GenLayer runtime."""
    import hashlib
    from datetime import datetime, timezone

    source = open(GATE_PATH).read()
    ns = dict(re=re, json=json, hashlib=hashlib, datetime=datetime, timezone=timezone, u256=int)
    exec(source[source.index('BASE_RPC = "'):source.index("def read_token")], ns)
    return ns
