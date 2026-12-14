"""PoolGate: listing tokens whose own project site presents them, in direct mode."""

import json

import pytest

from .conftest import NOW, QUOTE, SITE, T, TOKEN, abi_str, at, rpc_answer, serve, word

DAY = 86400
LIST_EXPIRES = 1797246000 + 30 * DAY  # 2026-12-14T11:00:00 UTC + 30 days


# --- plain functions ---------------------------------------------------------------------------------------------


def test_abi_strings_and_old_bytes32_symbols_decode(pure):
    assert pure["abi_string"](abi_str("LUMEN")) == "LUMEN"
    assert pure["abi_string"]("0x" + "4d4b52".ljust(64, "0")) == "MKR"
    assert pure["abi_string"]("0x") == ""
    assert pure["abi_string"]("0x" + word(32) + word(10**6)) == ""  # a length no symbol has


@pytest.mark.parametrize("body, state", [
    (rpc_answer(), "ok"),
    (rpc_answer(code="0x"), "no_code"),
    (rpc_answer(symbol=""), "not_erc20"),
    (rpc_answer(decimals=300), "not_erc20"),
    (rpc_answer(error=True), "error"),
    (json.dumps([{"jsonrpc": "2.0", "id": 0, "error": {"code": -32000, "message": "busy"}}]).encode(), "error"),
])
def test_token_facts_states(pure, body, state):
    assert pure["token_facts"](body.decode())["state"] == state


def test_token_facts_of_a_token(pure):
    f = pure["token_facts"](rpc_answer().decode())
    assert f == {"state": "ok", "name": "Lumen", "symbol": "LUMEN", "decimals": 18, "code_bytes": 5}


def test_the_batch_asks_for_code_name_symbol_and_decimals(pure):
    calls = json.loads(pure["batch_body"](T))
    assert [c["method"] for c in calls] == ["eth_getCode", "eth_call", "eth_call", "eth_call"]
    assert [c["params"][0]["data"] for c in calls[1:]] == ["0x06fdde03", "0x95d89b41", "0x313ce567"]


@pytest.mark.parametrize("text, found", [
    ("The official $LUMEN token", True),
    ("lumen is our token", True),
    ("LUMENX is another project", False),
    ("ILLUMENATE", False),
    ("", False),
])
def test_the_symbol_must_be_a_word_of_its_own(pure, text, found):
    assert pure["symbol_on_page"]("LUMEN", text) is found


@pytest.mark.parametrize("raw, word_", [("TOKEN", "TOKEN"), ("other_chain.", "OTHER_CHAIN"), ("I think TOKEN", "TOKEN"),
                                        ("yes", "UNCLEAR"), ("", "UNCLEAR")])
def test_the_model_answer_is_one_known_word(pure, raw, word_):
    assert pure["answer_of"](raw) == word_


def test_the_order_hash_is_the_same_text_and_hash_as_on_base(pure):
    # Asserted with the same values in evm/test/OfficialPool.t.sol (OfficialRegistry.canonical + sha256).
    text = pure["canonical"](7, "0x1a29Bc6838Ed205ed29546afd9318c3FA5A66868", "LIST", 1767225600, "lumen.example.org", "LUMEN")
    assert text == "7|0x1a29bc6838ed205ed29546afd9318c3fa5a66868|LIST|1767225600|lumen.example.org|LUMEN"
    assert pure["order_hash"](7, T, "LIST", 1767225600, "lumen.example.org", "LUMEN") == \
        "0x47edcf81a47f2e4bba011ab364f333018ddbe7f24c91be0985101b68f4333447"


# --- vouch -------------------------------------------------------------------------------------------------------


def test_a_token_its_site_presents_is_listed(g):
    g.set_claim()
    o = g.vouch()
    assert o["seq"] == 0 and o["kind"] == "LIST" and o["token"] == T and o["site"] == SITE and o["symbol"] == "LUMEN"
    assert o["expires"] == LIST_EXPIRES
    assert o["hash"] == "0x" + __import__("hashlib").sha256(
        f"0|{T}|LIST|{LIST_EXPIRES}|{SITE}|LUMEN".encode()).hexdigest()
    l = g.listing()
    assert l["status"] == "LISTED" and l["name"] == "Lumen" and l["decimals"] == 18 and l["evidence"] == "ab" * 32
    assert json.loads(g.c.stats()) == {"tokens": 1, "listed": 1, "orders": 1}


@pytest.mark.parametrize("answer, why", [
    ("OTHER_CONTRACT", "another kind of contract"),
    ("OTHER_CHAIN", "on another chain"),
    ("UNCLEAR", "could not tell"),
])
def test_the_model_must_see_the_token_itself_on_base(g, direct_vm, answer, why):
    g.set_claim()
    with direct_vm.expect_revert(why):
        g.vouch(answer=answer)
    assert g.listing() is None


@pytest.mark.parametrize("rpc, why", [
    ({"code": "0x"}, "no contract at this address"),
    ({"symbol": ""}, "does not answer like an ERC-20"),
    ({"symbol": "LUMN"}, "does not write the token's symbol"),
    ({"error": True}, "could not be read right now"),
])
def test_what_base_says_about_the_token_is_checked_by_code(g, direct_vm, rpc, why):
    g.set_claim()
    with direct_vm.expect_revert(why):
        g.vouch(**rpc)


def test_an_impostor_with_the_same_symbol_has_no_claim(g, direct_vm):
    g.set_claim()
    with direct_vm.expect_revert("has no record"):
        g.vouch(token="0x" + "12" * 20)


@pytest.mark.parametrize("kw, why", [
    ({"status": "NOT_OFFICIAL"}, "claim on"),
    ({"status": "UNCLEAR", "reason": "the page could not be read"}, "is UNCLEAR"),
    ({"confirmed_at": "2026-12-01T11:00:00"}, "check its page again first"),
])
def test_the_site_claim_must_be_official_and_fresh(g, direct_vm, kw, why):
    g.set_claim(**kw)
    with direct_vm.expect_revert(why):
        g.vouch()


def test_a_listed_token_is_not_listed_twice(g, direct_vm):
    g.set_claim()
    g.vouch()
    with direct_vm.expect_revert("already listed under lumen.example.org"):
        g.vouch()


def test_inputs_are_checked(g, direct_vm):
    with direct_vm.expect_revert("token must be an EVM address"):
        g.vouch(token="lumen")


# --- recheck -----------------------------------------------------------------------------------------------------


def test_a_warning_on_the_site_delists_the_token(g):
    g.set_claim()
    g.vouch()
    g.set_claim(status="NOT_OFFICIAL", reason="the site warns about this address")
    o = g.recheck()
    assert o["seq"] == 1 and o["kind"] == "DELIST" and "warns" in o["reason"]
    assert g.listing()["status"] == "DELISTED"
    assert json.loads(g.c.stats())["listed"] == 0


def test_a_new_confirmation_refreshes_the_expiry(g, direct_vm):
    g.set_claim()
    g.vouch()
    with direct_vm.expect_revert("nothing to update"):
        g.recheck()
    g.set_claim(confirmed_at="2026-12-20T09:00:00")
    o = g.recheck()
    assert o["kind"] == "REFRESH" and o["expires"] == 1797757200 + 30 * DAY  # 2026-12-20T09:00:00 UTC + 30 days
    assert g.listing()["confirmed_at"] == "2026-12-20T09:00:00"


def test_a_delisted_token_comes_back_only_through_a_full_vouch(g, direct_vm):
    g.set_claim()
    g.vouch()
    g.set_claim(status="NOT_OFFICIAL")
    g.recheck()
    with direct_vm.expect_revert("not listed"):
        g.recheck()
    g.set_claim(confirmed_at="2026-12-14T11:50:00")
    o = g.vouch()
    assert o["seq"] == 2 and o["kind"] == "LIST"
    l = g.listing()
    assert l["status"] == "LISTED" and l["index"] == 0 and l["n_orders"] == 3
    assert json.loads(g.c.stats()) == {"tokens": 1, "listed": 1, "orders": 3}


def test_recheck_of_an_unknown_token(g, direct_vm):
    with direct_vm.expect_revert("not listed"):
        g.recheck()


# --- validators --------------------------------------------------------------------------------------------------


def test_validators_must_get_the_models_answer_themselves(g, direct_vm):
    g.set_claim()
    g.vouch()
    serve(direct_vm, answer="OTHER_CONTRACT")
    assert direct_vm.run_validator() is False
    serve(direct_vm, answer="TOKEN")
    assert direct_vm.run_validator() is True


def test_validators_must_read_the_same_token_from_base(g, direct_vm):
    g.set_claim()
    g.vouch()
    serve(direct_vm, name="Lumen v2")
    assert direct_vm.run_validator() is False
    serve(direct_vm, error=True)
    assert direct_vm.run_validator() is False


# --- views -------------------------------------------------------------------------------------------------------


def test_orders_are_the_relayers_feed(g, direct_vm):
    g.set_claim()
    g.vouch()
    g.set_claim(status="NOT_OFFICIAL")
    g.recheck()
    feed = g.orders()
    assert feed["total"] == 2 and [o["kind"] for o in feed["orders"]] == ["LIST", "DELIST"]
    assert g.orders(1, 25)["orders"][0]["seq"] == 1
    assert g.orders(0, 1000)["orders"] == feed["orders"]  # capped at 25 a page
    assert json.loads(g.c.config())["registry"] == "0x" + "bb" * 20


def test_listings_page(g):
    g.set_claim()
    g.vouch()
    page = json.loads(g.c.list_tokens(0, 25))
    assert page["total"] == 1 and page["listings"][0]["symbol"] == "LUMEN"
    assert NOW.startswith(page["listings"][0]["listed_at"][:10])
