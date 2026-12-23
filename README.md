# OfficialPool

**A Uniswap v4 hook on Base that opens pools only for tokens the project's own website presents as its official
token, as read by GenLayer validators. If the site later warns about the token, buying and adding liquidity stop;
selling and leaving stay open.**

Site: [officialpool-bars26.vercel.app](https://officialpool-bars26.vercel.app) ·
Live run: [docs/REPRODUCTION.md](docs/REPRODUCTION.md) ·
Video: [youtu.be/3KLk-M0gjCc](https://youtu.be/3KLk-M0gjCc)

Copies of a token with the same name and symbol cost one transaction, and so does a Uniswap pool for any of them. A
buyer who searches by name can end up in the copy's pool. The project's own website settles which address is the
real one, but no contract on Base can read a website. OfficialPool splits the work:

| Where | Contract | Job |
|---|---|---|
| GenLayer | [OfficialAddress v1.1](https://github.com/bars26/genlayer-officialaddress) | Reads a page of the site: does it present this address as its own? (existing primitive, unchanged) |
| GenLayer | [`PoolGate`](contracts/pool_gate.py) | Lists a token only on a fresh `OFFICIAL` claim, after validators read the token from Base themselves; delists it when the claim ends |
| Base | [`OfficialRegistry`](evm/src/OfficialRegistry.sol) | Applies PoolGate's orders in sequence, each once, and checks the token's symbol on-chain again |
| Base | [`OfficialPoolHook`](evm/src/OfficialPoolHook.sol) | Uniswap v4 hook: checks the registry on pool creation, every liquidity add and every buy |

## What decides a listing

`vouch(token, site)` on PoolGate, open to anyone:

1. **The site's own claim.** OfficialAddress must hold an `OFFICIAL` record for this site and address, confirmed
   within the last 7 days. PoolGate never reads the site itself, so it inherits OfficialAddress's v1.1 rules (the role
   and the page length are bound by every validator).
2. **The chain, read by every validator.** Each validator sends one JSON-RPC batch to Base Sepolia: `eth_getCode`,
   `name()`, `symbol()`, `decimals()`. No code, or no ERC-20 answers, is a refusal in plain code. Validators must agree
   on every field, not only on the verdict.
3. **The symbol must be in the site's words.** Code checks that the on-chain symbol appears as a whole word in the
   passage or the page title the site was read with. A copy named `LUMEN` at another address fails step 1 anyway; a
   real address whose symbol the site never mentions fails here.
4. **A model, last and narrow.** Only when steps 1-3 pass is a model asked one question about the passage: does it
   present this token on this chain (`TOKEN`), another contract (`OTHER_CONTRACT`), another chain (`OTHER_CHAIN`), or
   is it `UNCLEAR`? Only `TOKEN` lists. Validators must give the same answer.

A listing lasts 30 days from the site's confirmation. `recheck(token)`, open to anyone, ends it when OfficialAddress no
longer holds the claim as `OFFICIAL` (`DELIST`) and extends it when the site confirmed it again (`REFRESH`). Both are
plain code over OfficialAddress's record, with no new reading.

## From GenLayer to Base

Each listing change is an order with a sequence number. Its canonical text is
`seq|token|KIND|expires|site|symbol`, and PoolGate stores its sha256. Base cannot read GenLayer before mainnet, so no
single key is trusted to say what an order was (the first version had one relayer key; the review showed that key
alone could list any token):

- **Two of three attestors sign.** `OfficialRegistry.submit` takes an order only with signatures from 2 of its 3
  attestors over its sha256 (EIP-191, bound to the chain and the registry's address). Each attestor reads the order
  from PoolGate on GenLayer and recomputes the hash before signing ([`scripts/attest.mjs`](scripts/attest.mjs)). One key
  alone is refused (`NotEnoughSignatures`), and so are a key used twice and a key that is not an attestor.
- **The risky direction waits.** A `DELIST` applies at once. A `LIST` or `REFRESH`, which makes or keeps a token
  tradable, is queued for 30 minutes, and any single attestor can `veto` it until it settles.
- **The attestor left over must confirm.** After the delay `settle` needs the order's fields, which must hash to the
  queued hash, and one more signature from an attestor that did not sign it into the queue, over a different message.
  Attestor 3 reads the order from PoolGate's finalized state, once the delay is over, before it confirms
  ([`attestor-site/api/confirm.ts`](attestor-site/api/confirm.ts), with its own key). **Silence lists nothing.** In
  v1.1 a queued `LIST` settled unless somebody vetoed it in time, and the watcher meant to do that was a GitHub schedule
  set to every 10 minutes that GitHub started every 3 to 6 hours. That [workflow](.github/workflows/watch.yml) is now
  only a backstop ([`scripts/watch.mjs`](scripts/watch.mjs)).
- **Order and per-token order.** New numbers are taken as `seq == nextSeq`; a vetoed number can be submitted again with
  the order PoolGate recorded. For one token, an order older than the last applied one is refused, so a `LIST` settled
  late cannot undo a later `DELIST`.
- **Base checks what it can.** It refuses, and records why, a `LIST` of a token already listed, an address with no code
  or a token whose `symbol()` is not the order's symbol; a `REFRESH` that is not newer; a `DELIST` of a token never
  listed. Both chains store sha256 of the same text, and the site compares them order by order.

What is left to trust: that all three attestors do not sign the same forged `LIST`. The price is liveness: one attestor
can hold a listing back, by a veto or by silence, never create one; and two can stop trading with a forged `DELIST`. In this demo one person holds all three keys; the contract enforces
the threshold whoever holds them, and independent operators would each run one. GenLayer's own bridge
([studio bridge boilerplate](https://github.com/genlayer-foundation/genlayer-studio-bridge-boilerplate)) carries
messages to EVM chains through a relayer role in the same way until mainnet; this registry asks more of it than a
single key.

## What the hook does

`OfficialPoolHook` uses `beforeInitialize`, `beforeAddLiquidity` and `beforeSwap` (address flags `0x2880`, mined with
CREATE2). ETH and Circle's USDC are the base assets; the other side of a pool is the listed token.

| Action | Rule | Refusal |
|---|---|---|
| Create a pool | The non-base token is listed and not expired | `NotListed`, `NotTradable`, `NoListedToken` |
| Add liquidity | Same | `NotTradable` |
| Buy the token | Same | `BuyClosed` |
| Sell the token, remove liquidity | Always open | - |

Delisting never traps anyone: holders can sell and liquidity providers can leave. `canCreate(a, b)` returns the
reason as text for wallets and front ends.

## Live run

On 23 December 2026 (v1.2: a `LIST` settles only with the third attestor's confirmation), GenLayer Studio and Base
Sepolia, with the demo project [Lumen Garden](https://lumen-garden-bars26.vercel.app) and its token `LUMEN`
([`0x7b67…92ab`](https://sepolia.basescan.org/token/0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab)). An impostor with
the same name and symbol is at [`0x2148…abaf`](https://sepolia.basescan.org/token/0x2148009ac1e3e55c60c0e01ef98810607f1dabaf).
Every transaction is in [docs/REPRODUCTION.md](docs/REPRODUCTION.md). Earlier runs are kept:
[v1.1](docs/REPRODUCTION-v1.1.md) (attestors, delay and veto) and [v1](docs/REPRODUCTION-v1.md) (single relayer).

| # | Step | Result | Transaction |
|---|---|---|---|
| 1 | The token page of Lumen Garden presents LUMEN as the site's own | OfficialAddress: `OFFICIAL` | [GenLayer](https://explorer-studio.genlayer.com/tx/0xb2af0481e85bd5801b100e672a8604111e7f04b9e3cace830958deb657a3b442) |
| 2 | Vouch for the impostor (same name and symbol, other address) | Refused: OfficialAddress has no record of it on the site | [GenLayer](https://explorer-studio.genlayer.com/tx/0x99e8ce04788c5bc4603d780e6b930c981e2a525853f5e1e5cfdc354e53459418) |
| 3 | Create an ETH pool for the impostor on Uniswap v4 | Reverted: `NotListed` from the hook | [Base](https://sepolia.basescan.org/tx/0x7e5a27517e6008f532c1012ef83e82185544a56fd3280910b9be5e55872a77ca) |
| 4 | Vouch for LUMEN: validators read it from Base and the site's passage | Listed, order #0 `LIST` | [GenLayer](https://explorer-studio.genlayer.com/tx/0x6c1636c04e36d3565c09b53ba01f0f190c068dcc87caf2738d6b0c01f0cbc473) |
| 5 | Attestors 1 and 2 read order #0 on GenLayer, sign it; it is submitted | Queued for 30 minutes, same sha256 on both chains | [Base](https://sepolia.basescan.org/tx/0x159ed1104518934bfda318e4682f62de35a25d091e4c639f980721cfe9f97e22) |
| 6 | **A forged `LIST` of the impostor, one key:** matching symbol, future expiry, as order #1 | Reverted: `NotEnoughSignatures(1, 2)` | [Base](https://sepolia.basescan.org/tx/0x2fa6a1f8f17af8bee5338d41b4d5c7a0cc1463eb3a22bcddf2bfb11779533c95) |
| 7 | **The same `LIST`, attestors 1 and 2 compromised** | Queued, not tradable | [Base](https://sepolia.basescan.org/tx/0x9219ff924938ec4fcf1724a311ee9ccf1c9f5cc3b1ba432fe0075a17576d8880) |
| 8 | After 30 minutes attestor 3 confirms order #0 | Applied: LUMEN listed on Base | [Base](https://sepolia.basescan.org/tx/0x3159fae44cc45355757f754f12ebf01b22e453a4a1d8d1f2c5dee83eb41a402e) |
| 9 | **Nobody vetoed the forged `LIST` and its delay is over too:** settle it without a confirmation, then with one from attestor 1, which queued it | Both reverted (`BadSignature()`, `ConfirmerSignedTheQueue(0x42f0…0eeb)`); the impostor's pool is still refused | [Base](https://sepolia.basescan.org/tx/0x5e8eb7c7202f9120da66072ec4d3c77f1e910a68d325d670984b96e4769d5405) · [Base](https://sepolia.basescan.org/tx/0xefd0f42bf020d5156b2d6296dc632e3d14077a92ac79201beb37d6bc7b4d4169) · [Base](https://sepolia.basescan.org/tx/0x52370429becdb661fa9d14da45fe60c6cdcc56388a326be153624c4f40c31b30) |
| 10 | Attestor 3 compares with PoolGate: "PoolGate has no order 1" | Vetoed, after its delay; the number is free again | [Base](https://sepolia.basescan.org/tx/0xced1bcf36ad5ccbfd17eab2f0c891f2d314676c1ee7357eb10281e7088fbee80) |
| 11 | Create and fill the ETH/LUMEN pool through the hook | Pool created, liquidity added | [Base](https://sepolia.basescan.org/tx/0x67f41e145b76623ab1866ff247548acee9a1c6daf2d30d83579c39454195c1c6) · [Base](https://sepolia.basescan.org/tx/0x4c2f0363230ffa3d3df3efe7d29b71a38fb4f69cdd22f7ffe4ba093e2cd3b18d) |
| 12 | Buy and sell LUMEN | Both OK | [Base](https://sepolia.basescan.org/tx/0x91e95cc92a51dd58c1e340babf5bd28b3249bdc45971bd01b0487d41703d81b4) · [Base](https://sepolia.basescan.org/tx/0xa3059c71b0828aba70fa0013e91f82b9e601c31bb546cdbd9fa3b9372bafbfc8) |
| 13 | The site's security notice warns about LUMEN | OfficialAddress: `NOT_OFFICIAL` (`WARNING`) | [GenLayer](https://explorer-studio.genlayer.com/tx/0xa38a11a087c8651e524dc0324063c54384ccfd262cd37d043d0164b80f029547) |
| 14 | Recheck LUMEN on PoolGate | Order #1 `DELIST`, plain code, no new reading | [GenLayer](https://explorer-studio.genlayer.com/tx/0xbf47462a101da1d965525176efa3fb83fa929a78fb844b2c479e819f94b32289) |
| 15 | Attestors 1 and 2 sign the `DELIST`; submitted in the vetoed number #1 | Applied at once (the safe direction does not wait), same sha256 | [Base](https://sepolia.basescan.org/tx/0x6e82f9972e76b3904828573db2be111a225ad7640a09b694a4207de27983ca93) |
| 16 | Buy LUMEN / add liquidity | Reverted: `BuyClosed` / `NotTradable` from the hook | [Base](https://sepolia.basescan.org/tx/0xeaeafe5f37e40a61d2063de534b12284a6086bbf4359ac5c3cf81862cc0c1020) · [Base](https://sepolia.basescan.org/tx/0x055382fed204171d4b3d76f972ff22ff2d808a654c68d54cf4ea70b438ae1c36) |
| 17 | Sell LUMEN / remove liquidity | Both OK: nobody is trapped | [Base](https://sepolia.basescan.org/tx/0xcc12884ab2edac08d05cfd8f01c8bc944da8378bece7ae901f25c6c370cf6e28) · [Base](https://sepolia.basescan.org/tx/0x72bc4238bcd11909fbe42eec431aa1ddf633c9b21d88d5289cfff776820fb7bc) |
| 18 | Vouch for LUMEN again | Refused: the site's claim is `NOT_OFFICIAL` | [GenLayer](https://explorer-studio.genlayer.com/tx/0x05928d1ac89a8bfb278ac9105bac8dec49f58aab6ee3e354ec89f1f5c026856c) |

PoolGate `stats()` after the run: tokens 1, listed 0, orders 2; both orders have the same sha256 on
GenLayer and Base, and the forged order's hash is on Base only as a vetoed entry.

### From the site, with MetaMask (v1.2)

On 23 December 2026, after the run, from [the site](https://officialpool-bars26.vercel.app/#act) with a MetaMask
wallet (`0x4F80…06bf`):

| # | Button | Result | Transaction |
|---|---|---|---|
| 1 | Read the page, 6 minutes after the run's last reading | Refused: OfficialAddress reads an address on a site once in 10 minutes | [GenLayer](https://explorer-studio.genlayer.com/tx/0x8c4318adcc15d477e96ce621a39332f19f4e26eaf3a5fdc3b7d0f53e4966fa84) |
| 2 | List the token, while the site's warning is the last reading | Refused: the claim is `NOT_OFFICIAL` | [GenLayer](https://explorer-studio.genlayer.com/tx/0xd933c5141333ecfa67a67ef6a96609f2712cbb8c83431223a0053214a82194a8) |
| 3 | Read the page (`token.html`), an hour later | OfficialAddress: `OFFICIAL` again | [GenLayer](https://explorer-studio.genlayer.com/tx/0xfc7b2fddffac2e617834e7867499ad170598aa71aa4504c15f645d7f916bfeaa) |
| 4 | List the token | Order #2 `LIST` (sha256 `0xee5908e7…`) | [GenLayer](https://explorer-studio.genlayer.com/tx/0x33426b30df021ddc5ffe69e42134e87cec0ed3b803d8241cf0fab3d46c5955e7) |
| 5 | (the site's `/api/relay`) | Attestors 1 and 2 signed order #2; queued until 06:06 UTC, same sha256 on Base | [Base](https://sepolia.basescan.org/tx/0xd1280e12b8ed5ad176ce76cf495d961a94a1567e13d4838ccd5392be449be68e) |
| 6 | Submit and settle, after 30 minutes | Attestor 3 confirmed order #2 from its own deployment; applied: LUMEN tradable again | [Base](https://sepolia.basescan.org/tx/0xa5fb559ef4edbd381476e49bcf3d5d725c21665859eca4a64d6c757d5f337c1b) |
| 7 | Create an ETH pool, 1% tier | ETH/LUMEN pool `0xc258…491b` (fee 10000, tick spacing 200) created through the v1.2 hook | [Base](https://sepolia.basescan.org/tx/0x539c92e64826e072dc8552138ad729c6ce42d3814a24b5120ca3b2e0711de540) |

### From the site, with MetaMask (v1.1)

On 15 December 2026, after the run, from [the site](https://officialpool-bars26.vercel.app/#act) with a MetaMask
wallet (`0x4F80…06bf`):

| # | Button | Result | Transaction |
|---|---|---|---|
| 1 | Read the page (`token.html`) | OfficialAddress: `OFFICIAL` again | [GenLayer](https://explorer-studio.genlayer.com/tx/0xfd1e6d32856204fb1187f6939192fe5b6ff89e4b50d2c9e49d626592c10943b6), FINALIZED |
| 2 | List the token | Order #2 `LIST` (sha256 `0x962c4138…`) | [GenLayer](https://explorer-studio.genlayer.com/tx/0x806360ddbf15b0b27a9691f7315e16e84dc4b3b37954a9899d4918ddb249c05c), FINALIZED |
| 3 | (the site's `/api/relay`) | Attestors 1 and 2 signed order #2; queued until 13:45 UTC, same sha256 on Base; the watcher left it alone | [Base](https://sepolia.basescan.org/tx/0x015d064e2538aec13126fc12b15c152eba6fc859884085cd636e137be135cc4d) |
| 4 | Submit and settle, after 30 minutes | Order #2 applied: LUMEN tradable again | [Base](https://sepolia.basescan.org/tx/0xb73caaad9511a8a26fbc782b4fa64f20a104dd8c38cb9d6e328cb614d8aa5950) |
| 5 | Create an ETH pool, 1% tier | ETH/LUMEN pool `0xd312…69b0` (fee 10000, tick spacing 200) created through the v1.1 hook | [Base](https://sepolia.basescan.org/tx/0xc3b8179555b1e8c57bc04ca4e9255c2fa1563387878564e24d5b12125df95af8) |

### From the site, with MetaMask (v1)

On the v1 contracts (single relayer), the same token was listed again from [the site](https://officialpool-bars26.vercel.app/#act)
with a MetaMask wallet (`0x4F80…06bf`), one transaction per button, on 14 December 2026:

| # | Button | Result | Transaction |
|---|---|---|---|
| 1 | Read the page (`token.html`) | OfficialAddress: `OFFICIAL` again | [GenLayer](https://explorer-studio.genlayer.com/tx/0xe6ac1dfab8c10d9a50ff6054fd1f9e13ea4d0ce3c22f57337c774b204cbb6dba), FINALIZED |
| 2 | List the token | Order #2 `LIST`; the site's `/api/relay` applied it on Base, same sha256 | [GenLayer](https://explorer-studio.genlayer.com/tx/0x3b2ed4d6587d0507b7d0d9609527a06322aff1cadb19670c2ac78b571b5b8330) · [Base](https://sepolia.basescan.org/tx/0x27df4632d8202a8e06d25c2d06f950208de83ab99ea91a7ae66b976e6f357aaf) |
| 3 | Create an ETH pool, 1% tier | ETH/LUMEN pool `0xd6d6…456e` (fee 10000, tick spacing 200) created through the hook | [Base](https://sepolia.basescan.org/tx/0x4f0d3e8aff0aac306c4954d7d860d98818ccb34f6e9d9d2064f590e384ef1ab0) |

Contracts (v1.2): PoolGate
[`0xF979D5668cF6EFB15872F7EA43c24E220BCBdaE1`](https://explorer-studio.genlayer.com/address/0xF979D5668cF6EFB15872F7EA43c24E220BCBdaE1)
(Studio), OfficialRegistry
[`0xa236a717d8b399949fe1ce58140011609621a664`](https://sepolia.basescan.org/address/0xa236a717d8b399949fe1ce58140011609621a664)
(attestors `0x42f02B1e8ADbAA629B8B334BE65b866455440eeb`, `0x999f9faC3a9d7229D048Da5eCc8010E19cCDe63F`, `0xB50CA894c5Ffc845e979C4e280c48d4fEa2Cd97C`, 2 of 3 and the third's confirmation, 30-minute delay),
OfficialPoolHook
[`0x98B422FbDB1afFF2E6C9122CA1f05FEB5C4B6880`](https://sepolia.basescan.org/address/0x98B422FbDB1afFF2E6C9122CA1f05FEB5C4B6880)
on Base Sepolia, against Uniswap's own v4 PoolManager
[`0x05E7…3408`](https://sepolia.basescan.org/address/0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408). Superseded: v1.1
(a queued `LIST` settled without a confirmation: registry `0x617b…a246`, hook `0xA44c…A880`, PoolGate `0x6493…8771`)
and v1 (single relayer: registry `0x2939…100d`, hook `0x844E…A880`, PoolGate `0x2450…8EC2`).

## Run it

GenLayer contract:

```bash
python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/genvm-lint check contracts/pool_gate.py
.venv/bin/python -m pytest tests/direct -q        # 42 tests, Base RPC and model mocked
```

Base contracts (Foundry, Uniswap v4-core v4.0.0):

```bash
git submodule update --init --recursive
cd evm && forge test                              # 27 tests against a real PoolManager
```

Deploy and run the demo (keys in `~/.config/genlayer-demos/officialpool-keys.json`, test ETH on Base Sepolia):

```bash
npm install
node scripts/deploy-base.mjs                                        # registry, mined hook, demo tokens
node scripts/deploy.mjs contracts/pool_gate.py <OfficialAddress> <registry>
node scripts/demo.mjs                                               # resumable, writes docs/demo-run.json
node scripts/reproduction.mjs                                       # docs/REPRODUCTION.md
```

The site is in [`site/`](site) (Vite; `/api/relay` needs `SUBMITTER_KEY`, `ATTESTOR1_KEY` and `ATTESTOR2_KEY`).
Attestor 3 is its own deployment, [`attestor-site/`](attestor-site) (`ATTESTOR3_KEY`); the watcher workflow needs the
repository secret `WATCHER_KEY`.

## Limits

- **Not a safety rating.** A listing says the project's own site presents the address as its token, nothing about
  the project. A scam's own site can list the scam's token.
- **The site is the authority.** Whoever controls the site controls the listing, including after a takeover; a
  security notice on the site is also what ends it.
- **Attestors, not proofs.** Base lists what 2 of 3 attestors sign and the third confirms. If one attestor stops, new
  listings wait for it; if all three collude, they can list a token PoolGate never listed. A `DELIST` they withhold
  leaves a token tradable until its expiry (at most 30 days after the site's last confirmation).
- **Existing positions.** Delisting stops buys and new liquidity in every pool with the hook. It cannot stop trading
  of the same token in pools without the hook, which is the point: buyers can choose pools that check.
- **Testnets only.** GenLayer Studio and Base Sepolia; the demo tokens have no value.

## Credits

Built with GenLayer Studio, genlayer-js, genlayer-testing-suite, Foundry and Uniswap v4-core. The site claim comes
from [OfficialAddress](https://github.com/bars26/genlayer-officialaddress). MIT License.
