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
`seq|token|KIND|expires|site|symbol`, and PoolGate stores its sha256. A relayer copies orders to
`OfficialRegistry.applyOrder`, which:

- accepts orders only from the relayer address and only as `seq == nextSeq`, so orders cannot be skipped, reordered
  or repeated;
- computes the sha256 of the same text, so anyone can compare the two chains order by order (the site does);
- refuses, and records why, an order that does not fit what it can check itself: `LIST` of a token already listed,
  an address with no code, a token whose `symbol()` is not the order's symbol; `REFRESH` that is not newer; `DELIST`
  of a token never listed.

The relayer is trusted to be live, not to be right: it can delay an order, never change one. The relayer here is
[`scripts/relay.mjs`](scripts/relay.mjs) and the site's [`/api/relay`](site/api/relay.ts), which anyone can trigger.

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

On 14 December 2026, GenLayer Studio and Base Sepolia, with the demo project
[Lumen Garden](https://lumen-garden-bars26.vercel.app) and its token `LUMEN`
([`0x7b67…92ab`](https://sepolia.basescan.org/token/0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab)). An impostor with
the same name and symbol is at [`0x2148…abaf`](https://sepolia.basescan.org/token/0x2148009ac1e3e55c60c0e01ef98810607f1dabaf).
Every transaction is in [docs/REPRODUCTION.md](docs/REPRODUCTION.md).

| # | Step | Result | Transaction |
|---|---|---|---|
| 1 | The token page of Lumen Garden presents LUMEN as the site's own | OfficialAddress: `OFFICIAL` | [GenLayer](https://explorer-studio.genlayer.com/tx/0x9946536e8ef53b9ebd256bbdf7a88e6e6afd8c52b8bfe3c87381f56ab64bd34b) |
| 2 | Vouch for the impostor (same name and symbol, other address) | Refused: OfficialAddress has no record of it on the site | [GenLayer](https://explorer-studio.genlayer.com/tx/0xfaa9e952bec5046262ff3951358d17206b84e7d38d781c8c442a02b2565b8d3e) |
| 3 | Create an ETH pool for the impostor on Uniswap v4 | Reverted: `NotListed` from the hook | [Base](https://sepolia.basescan.org/tx/0x9fb03132846a6b90748ae8ff3325fd53e36a674ce0479e4946f61b48fa9fa0c1) |
| 4 | Vouch for LUMEN: validators read it from Base and the site's passage | Listed, order #0 `LIST` until 13 Jan 2027 | [GenLayer](https://explorer-studio.genlayer.com/tx/0x0a9a7b53e26935b38d8543846cd0eecf5e337d5beedf758a13bb3696e6148637) |
| 5 | Relay order #0 to OfficialRegistry | Applied; same sha256 on both chains | [Base](https://sepolia.basescan.org/tx/0x1f6f38cde67961a8a1eaba2ce0d85958a25a3a97a89ac200bd4693974095a5ea) |
| 6 | Create and fill the ETH/LUMEN pool through the hook | Pool created, liquidity added | [Base](https://sepolia.basescan.org/tx/0xf90d1dbf0b1c6b4db9a116f6a6b366c35dcd55bc5a17f4bbe002aa71e90b1b62) · [Base](https://sepolia.basescan.org/tx/0xe26378502aa87b949b417104104175f9ef13f1287c017d89ddcf3e4b3ac81d71) |
| 7 | Buy and sell LUMEN | Both OK | [Base](https://sepolia.basescan.org/tx/0xb20917d5fb776d5bb0ef30084fdbbfdcffb004cc5274f4c352d984ce8abcb464) · [Base](https://sepolia.basescan.org/tx/0x135e7b1557aa5f641da38bb170725b880c88da3164a11b4caae5569759e85d00) |
| 8 | The site's security notice warns about LUMEN | OfficialAddress: `NOT_OFFICIAL` (`WARNING`) | [GenLayer](https://explorer-studio.genlayer.com/tx/0xfdc0cac1cbea280831b37a0a0c48dcc551efcbf47b1cfcd9f0e838e5279ec87f) |
| 9 | Recheck LUMEN on PoolGate | Order #1 `DELIST`, plain code, no new reading | [GenLayer](https://explorer-studio.genlayer.com/tx/0xf62d7848a0fdb38f7779e9b14e4bf994fb92f477d30d153a1a871260a3e6e708) |
| 10 | Relay order #1 | Applied; same sha256 on both chains | [Base](https://sepolia.basescan.org/tx/0xa9c373f4ff22558db8b3e5f36f18a868a2f045f730dee1708fce398471950fe4) |
| 11 | Buy LUMEN / add liquidity | Reverted: `BuyClosed` / `NotTradable` from the hook | [Base](https://sepolia.basescan.org/tx/0x8d8908923b26e423d8d85c4b4f95d09eadd74bc0631e1521614093695f41fc0e) · [Base](https://sepolia.basescan.org/tx/0xaa09acc860cae45e60505230577896ef6526faa95d378bb82cdc9cc31934d1c9) |
| 12 | Sell LUMEN / remove liquidity | Both OK: nobody is trapped | [Base](https://sepolia.basescan.org/tx/0x84552a4a82c0fc9a546f2c6f1015eede878d1ddce76e7f90e56eb338265d1339) · [Base](https://sepolia.basescan.org/tx/0x16e81f951f8c3d3d60f0d1334aaab9377da5140c8d9e217119ddda637b08f2e7) |
| 13 | Vouch for LUMEN again | Refused: the site's claim is `NOT_OFFICIAL` | [GenLayer](https://explorer-studio.genlayer.com/tx/0x2fc9bf5d876dc1506fc729abdfd1d167a209f15545f375d652746cb01d0e62ab) |

PoolGate `stats()` after the run: 1 token, 0 listed, 2 orders; both orders have the same sha256 on GenLayer and Base.

### From the site, with MetaMask

After the run, the same token was listed again from [the site](https://officialpool-bars26.vercel.app/#act) with a
MetaMask wallet (`0x4F80…06bf`), one transaction per button, on 14 December 2026:

| # | Button | Result | Transaction |
|---|---|---|---|
| 1 | Read the page (`token.html`) | OfficialAddress: `OFFICIAL` again | [GenLayer](https://explorer-studio.genlayer.com/tx/0xe6ac1dfab8c10d9a50ff6054fd1f9e13ea4d0ce3c22f57337c774b204cbb6dba), FINALIZED |
| 2 | List the token | Order #2 `LIST`; the site's `/api/relay` applied it on Base, same sha256 | [GenLayer](https://explorer-studio.genlayer.com/tx/0x3b2ed4d6587d0507b7d0d9609527a06322aff1cadb19670c2ac78b571b5b8330) · [Base](https://sepolia.basescan.org/tx/0x27df4632d8202a8e06d25c2d06f950208de83ab99ea91a7ae66b976e6f357aaf) |
| 3 | Create an ETH pool, 1% tier | ETH/LUMEN pool `0xd6d6…456e` (fee 10000, tick spacing 200) created through the hook | [Base](https://sepolia.basescan.org/tx/0x4f0d3e8aff0aac306c4954d7d860d98818ccb34f6e9d9d2064f590e384ef1ab0) |

Contracts: PoolGate
[`0x2450f71b687a8BE9A3eA58D948dc24a853778EC2`](https://explorer-studio.genlayer.com/address/0x2450f71b687a8BE9A3eA58D948dc24a853778EC2)
(Studio), OfficialRegistry
[`0x2939a69a183250b1b25835c56d408fb5a4c6100d`](https://sepolia.basescan.org/address/0x2939a69a183250b1b25835c56d408fb5a4c6100d),
OfficialPoolHook
[`0x844E450B4f90483F61d98e5c66453DA73b8CA880`](https://sepolia.basescan.org/address/0x844E450B4f90483F61d98e5c66453DA73b8CA880)
on Base Sepolia, against Uniswap's own v4 PoolManager
[`0x05E7…3408`](https://sepolia.basescan.org/address/0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408).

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

The site is in [`site/`](site) (Vite; `/api/relay` needs `RELAYER_KEY`).

## Limits

- **Not a safety rating.** A listing says the project's own site presents the address as its token, nothing about
  the project. A scam's own site can list the scam's token.
- **The site is the authority.** Whoever controls the site controls the listing, including after a takeover; a
  security notice on the site is also what ends it.
- **One relayer.** It cannot change orders, but it can stop relaying. A second relayer would need the registry to
  accept more than one address; the sequence rule already makes that safe.
- **Existing positions.** Delisting stops buys and new liquidity in every pool with the hook. It cannot stop trading
  of the same token in pools without the hook, which is the point: buyers can choose pools that check.
- **Testnets only.** GenLayer Studio and Base Sepolia; the demo tokens have no value.

## Credits

Built with GenLayer Studio, genlayer-js, genlayer-testing-suite, Foundry and Uniswap v4-core. The site claim comes
from [OfficialAddress](https://github.com/bars26/genlayer-officialaddress). MIT License.
