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
  tradable, is queued for 30 minutes; during that time any single attestor can `veto` it. Attestor 3 is a watcher
  ([`scripts/watch.mjs`](scripts/watch.mjs), and a [scheduled workflow](.github/workflows/watch.yml) every 10 minutes)
  that vetoes any queued order PoolGate did not record. After the delay anyone settles the order by sending its fields
  again; they must hash to the queued hash.
- **Order and per-token order.** New numbers are taken as `seq == nextSeq`; a vetoed number can be submitted again with
  the order PoolGate recorded. For one token, an order older than the last applied one is refused, so a `LIST` settled
  late cannot undo a later `DELIST`.
- **Base checks what it can.** It refuses, and records why, a `LIST` of a token already listed, an address with no code
  or a token whose `symbol()` is not the order's symbol; a `REFRESH` that is not newer; a `DELIST` of a token never
  listed. Both chains store sha256 of the same text, and the site compares them order by order.

What is left to trust: that not all three attestors sign a forged `LIST` or let it through for 30 minutes. A vetoing
attestor can delay a listing, never create one. In this demo one person holds all three keys; the contract enforces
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

On 15 December 2026 (v1.1: attestors, delay and veto), GenLayer Studio and Base Sepolia, with the demo project
[Lumen Garden](https://lumen-garden-bars26.vercel.app) and its token `LUMEN`
([`0x7b67…92ab`](https://sepolia.basescan.org/token/0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab)). An impostor with
the same name and symbol is at [`0x2148…abaf`](https://sepolia.basescan.org/token/0x2148009ac1e3e55c60c0e01ef98810607f1dabaf).
Every transaction is in [docs/REPRODUCTION.md](docs/REPRODUCTION.md); the v1 run (single relayer) is kept in
[docs/REPRODUCTION-v1.md](docs/REPRODUCTION-v1.md).

| # | Step | Result | Transaction |
|---|---|---|---|
| 1 | The token page of Lumen Garden presents LUMEN as the site's own | OfficialAddress: `OFFICIAL` | [GenLayer](https://explorer-studio.genlayer.com/tx/0x6e80af0ce57dc42775fba259d3fd199d61a0db5036f04a7593d8bbd5c4bc0618) |
| 2 | Vouch for the impostor (same name and symbol, other address) | Refused: OfficialAddress has no record of it on the site | [GenLayer](https://explorer-studio.genlayer.com/tx/0xbeeeb0470c8c6ba9a57d81db1bf86dec59324f41d7959bb12d8b290402167c28) |
| 3 | Create an ETH pool for the impostor on Uniswap v4 | Reverted: `NotListed` from the hook | [Base](https://sepolia.basescan.org/tx/0x2ac417cc7e2f7f784e4f6abeea39094293ba0678b20ae38d71e8d96e57f953a3) |
| 4 | Vouch for LUMEN: validators read it from Base and the site's passage | Listed, order #0 `LIST` | [GenLayer](https://explorer-studio.genlayer.com/tx/0xf8fbc8b4194a52a2bfd4e2c61ae37b2fc37f927f6df141778089f581bce6a5cb) |
| 5 | Attestors 1 and 2 read order #0 on GenLayer, sign it; it is submitted | Queued for 30 minutes, same sha256 on both chains | [Base](https://sepolia.basescan.org/tx/0x179d5319adf444bd77d6337c963ead0488db9836cd6a396e8d5a1af2bdbf86ed) |
| 6 | **The review's attack, one key:** a `LIST` of the impostor (matching symbol, future expiry) as order #1 | Reverted: `NotEnoughSignatures(1, 2)` | [Base](https://sepolia.basescan.org/tx/0xec57c9900e5dd78fc310a4e07e55574edd370587ba7798dc8ab6e6595744c56f) |
| 7 | **The same `LIST`, attestors 1 and 2 compromised** | Queued, not tradable during the delay | [Base](https://sepolia.basescan.org/tx/0x7f02db8b3e4f195583958829e0e06d828027b6f85d0dac8261f10f4495a0aa82) |
| 8 | The watcher (attestor 3) compares with PoolGate: "PoolGate has no order 1" | Vetoed; the impostor's pool is still refused (`NotListed`) | [Base](https://sepolia.basescan.org/tx/0x38c1c222ef9032dd563d33411bf88ac1925ea70da3ecb41a80da3931f31b8203) · [Base](https://sepolia.basescan.org/tx/0x418de9d8d34010600969abdc93f0553ceb6f30c56e1f2e1796698837d7233a47) |
| 9 | After 30 minutes, settle order #0 | Applied: LUMEN listed on Base | [Base](https://sepolia.basescan.org/tx/0x60e126b785a90f98d554a3dc780edfb9d3e172d69b93782635ce4e1d1e2723cc) |
| 10 | Create and fill the ETH/LUMEN pool through the hook | Pool created, liquidity added | [Base](https://sepolia.basescan.org/tx/0x55150c7ed3a273811b94ac300220414f873fcdc19765600db7edcf7a53700ca6) · [Base](https://sepolia.basescan.org/tx/0xe272b577c775b5013962d24ca4fa6f95913cf61bf090480a1861205f4e89090a) |
| 11 | Buy and sell LUMEN | Both OK | [Base](https://sepolia.basescan.org/tx/0xce82dec08c95d588456bd0773d566786b7f43a6f4644f1e91dfda8a83ecf40e6) · [Base](https://sepolia.basescan.org/tx/0xa7a8ce40686d91eabb3c3c3c92fa07c31e09b5b287ddf9d15c58b4d8298491d4) |
| 12 | The site's security notice warns about LUMEN | OfficialAddress: `NOT_OFFICIAL` (`WARNING`) | [GenLayer](https://explorer-studio.genlayer.com/tx/0x09fc0b5d6d86ad332306fc7b7c6e397bf88776cce8006434e5de8ec94b701258) |
| 13 | Recheck LUMEN on PoolGate | Order #1 `DELIST`, plain code, no new reading | [GenLayer](https://explorer-studio.genlayer.com/tx/0xe089e91592e6dccdecce549310dc9ed2681c50dba532faf6c61fa5ca81029667) |
| 14 | Attestors 1 and 2 sign the `DELIST`; submitted in the vetoed number #1 | Applied at once (the safe direction does not wait), same sha256 | [Base](https://sepolia.basescan.org/tx/0x1b62067ee97d3894ed989e5dd9dd1e4573fa402508c32ef40311938e8b7ec796) |
| 15 | Buy LUMEN / add liquidity | Reverted: `BuyClosed` / `NotTradable` from the hook | [Base](https://sepolia.basescan.org/tx/0x8b2b269b5b94eb27a2592d97574ffea622c480e655efd5200c55bd8e5a3993a4) · [Base](https://sepolia.basescan.org/tx/0x7ccefa92821386bbf0b358bedd7322a17f01419c0b55883da92a2d6ecdaade87) |
| 16 | Sell LUMEN / remove liquidity | Both OK: nobody is trapped | [Base](https://sepolia.basescan.org/tx/0x17b799c244ed9b3ee822c478bc2e48f37032b09907034188c8f91215574874f0) · [Base](https://sepolia.basescan.org/tx/0xed3f5c0f574352edb87436c4468382d370aee73705042fe769c64e4b779df316) |
| 17 | Vouch for LUMEN again | Refused: the site's claim is `NOT_OFFICIAL` | [GenLayer](https://explorer-studio.genlayer.com/tx/0x4773b15cc227da4c05d264f3b9947a58359aa95ff8788962d51e63f6bc799a66) |

PoolGate `stats()` after the run: tokens 1, listed 0, orders 2; both orders have the same sha256 on
GenLayer and Base, and the forged order's hash is on Base only as a vetoed entry.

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

Contracts (v1.1): PoolGate
[`0x64938A24dd917714e3dC708Bea2C70f831F68771`](https://explorer-studio.genlayer.com/address/0x64938A24dd917714e3dC708Bea2C70f831F68771)
(Studio), OfficialRegistry
[`0x617bf0ec836b34a17cd9f1306a53bcec5fe7a246`](https://sepolia.basescan.org/address/0x617bf0ec836b34a17cd9f1306a53bcec5fe7a246)
(attestors `0x42f02B1e8ADbAA629B8B334BE65b866455440eeb`, `0x999f9faC3a9d7229D048Da5eCc8010E19cCDe63F`, `0xB50CA894c5Ffc845e979C4e280c48d4fEa2Cd97C`, 2 of 3, 30-minute delay),
OfficialPoolHook
[`0xA44c7C29a7b115d738eA2eAd5C89b1Bd37cbA880`](https://sepolia.basescan.org/address/0xA44c7C29a7b115d738eA2eAd5C89b1Bd37cbA880)
on Base Sepolia, against Uniswap's own v4 PoolManager
[`0x05E7…3408`](https://sepolia.basescan.org/address/0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408). The v1 contracts
(single relayer: registry `0x2939…100d`, hook `0x844E…A880`, PoolGate `0x2450…8EC2`) are superseded.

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
cd evm && forge test                              # 19 tests against a real PoolManager
```

Deploy and run the demo (keys in `~/.config/genlayer-demos/officialpool-keys.json`, test ETH on Base Sepolia):

```bash
npm install
node scripts/deploy-base.mjs                                        # registry, mined hook, demo tokens
node scripts/deploy.mjs contracts/pool_gate.py <OfficialAddress> <registry>
node scripts/demo.mjs                                               # resumable, writes docs/demo-run.json
node scripts/reproduction.mjs                                       # docs/REPRODUCTION.md
```

The site is in [`site/`](site) (Vite; `/api/relay` needs `SUBMITTER_KEY`, `ATTESTOR1_KEY` and `ATTESTOR2_KEY`; the
watcher workflow needs the repository secret `WATCHER_KEY`).

## Limits

- **Not a safety rating.** A listing says the project's own site presents the address as its token, nothing about
  the project. A scam's own site can list the scam's token.
- **The site is the authority.** Whoever controls the site controls the listing, including after a takeover; a
  security notice on the site is also what ends it.
- **Attestors, not proofs.** Base accepts what 2 of 3 attestors sign and none vetoes in 30 minutes. If attestors stop
  signing, orders stop; if all three collude, they can list a token PoolGate never listed. A `DELIST` they withhold
  leaves a token tradable until its expiry (at most 30 days after the site's last confirmation).
- **Existing positions.** Delisting stops buys and new liquidity in every pool with the hook. It cannot stop trading
  of the same token in pools without the hook, which is the point: buyers can choose pools that check.
- **Testnets only.** GenLayer Studio and Base Sepolia; the demo tokens have no value.

## Credits

Built with GenLayer Studio, genlayer-js, genlayer-testing-suite, Foundry and Uniswap v4-core. The site claim comes
from [OfficialAddress](https://github.com/bars26/genlayer-officialaddress). MIT License.
