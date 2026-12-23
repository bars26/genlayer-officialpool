# Live run

Run by `scripts/demo.mjs` with throwaway accounts on two test networks: GenLayer Studio and Base Sepolia.
**scout** reads pages and calls PoolGate; **attestor1** and **attestor2** read each order on GenLayer and sign its sha256;
**attestor3** is the watcher that vetoes forged listings; **relayer** only sends signed orders and settles them (gas, no
say); **trader** creates and trades pools; **deployer** made the demo tokens. In this demo one person holds all three
attestor keys; the contract enforces the threshold whoever holds them.

- PoolGate (GenLayer Studio): [`0x64938A24dd917714e3dC708Bea2C70f831F68771`](https://explorer-studio.genlayer.com/address/0x64938A24dd917714e3dC708Bea2C70f831F68771). Check its code: `node scripts/verify-code.mjs 0x64938A24dd917714e3dC708Bea2C70f831F68771`.
- OfficialAddress v1.1 (GenLayer Studio): [`0x4704D6321Ae2E8aF57a2587138fA510f8a2f86bF`](https://explorer-studio.genlayer.com/address/0x4704D6321Ae2E8aF57a2587138fA510f8a2f86bF) ([source](https://github.com/bars26/genlayer-officialaddress)).
- OfficialRegistry (Base Sepolia): [`0x617bf0ec836b34a17cd9f1306a53bcec5fe7a246`](https://sepolia.basescan.org/address/0x617bf0ec836b34a17cd9f1306a53bcec5fe7a246): 2 of 3 attestors (`0x42f02B1e8ADbAA629B8B334BE65b866455440eeb`, `0x999f9faC3a9d7229D048Da5eCc8010E19cCDe63F`, `0xB50CA894c5Ffc845e979C4e280c48d4fEa2Cd97C`) must sign; a LIST or REFRESH waits 30 minutes, when any one attestor can veto it.
- OfficialPoolHook (Base Sepolia): [`0xA44c7C29a7b115d738eA2eAd5C89b1Bd37cbA880`](https://sepolia.basescan.org/address/0xA44c7C29a7b115d738eA2eAd5C89b1Bd37cbA880) (CREATE2 salt `0x00000000000000000000000000000000000000000000000000000000000004ae`, flags 0x2880).
- Uniswap v4 PoolManager (Base Sepolia): [`0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408`](https://sepolia.basescan.org/address/0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408).
- LUMEN: [`0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab`](https://sepolia.basescan.org/address/0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab); the impostor with the same name and symbol: [`0x2148009ac1e3e55c60c0e01ef98810607f1dabaf`](https://sepolia.basescan.org/address/0x2148009ac1e3e55c60c0e01ef98810607f1dabaf).
- The demo project's site: [lumen-garden-bars26.vercel.app](https://lumen-garden-bars26.vercel.app/token.html).

The run comes from [`demo-run-v1.1.json`](demo-run-v1.1.json).

## OfficialAddress: the Lumen Garden token page presents LUMEN as the site's own

2026-12-15 12:19 UTC. OFFICIAL (last reading: OFFICIAL, the site presents the address as its own)

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `check("lumen-garden-bars26.vercel.app", "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "https://lumen-garden-bars26.verce…` | ACCEPTED / SUCCESS | {"site": "lumen-garden-bars26.vercel.app", "address": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "outcome": "OFFICIAL", "reason": "the site presents the address as its own", "role": "OFFICIAL", "status": "OFFICIAL", "… | [0x6e80af0c…](https://explorer-studio.genlayer.com/tx/0x6e80af0ce57dc42775fba259d3fd199d61a0db5036f04a7593d8bbd5c4bc0618) |

## PoolGate: the impostor (same name and symbol) has no claim, so it cannot be listed

2026-12-15 12:19 UTC. OfficialAddress has no record of 0x2148009ac1e3e55c60c0e01ef98810607f1dabaf on lumen-garden-bars26.vercel.app: check a page of the site there first

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `vouch("0x2148009ac1e3e55c60c0e01ef98810607f1dabaf", "lumen-garden-bars26.vercel.app")` | ACCEPTED / ERROR | OfficialAddress has no record of 0x2148009ac1e3e55c60c0e01ef98810607f1dabaf on lumen-garden-bars26.vercel.app: check a page of the site there first | [0xbeeeb047…](https://explorer-studio.genlayer.com/tx/0xbeeeb0470c8c6ba9a57d81db1bf86dec59324f41d7959bb12d8b290402167c28) |

## Base: a pool for the impostor is refused by the hook

2026-12-15 12:19 UTC. canCreate: not listed by PoolGate; initialize reverted with NotListed(0x2148009AC1E3E55C60c0e01EF98810607F1dAbaF) from the hook

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| trader | initialize ETH/impostor LUMEN pool | reverted: `NotListed(0x2148009AC1E3E55C60c0e01EF98810607F1dAbaF) from the hook` | [0x2ac417cc…](https://sepolia.basescan.org/tx/0x2ac417cc7e2f7f784e4f6abeea39094293ba0678b20ae38d71e8d96e57f953a3) |

## PoolGate: validators read LUMEN from Base and the site's passage, and list it

2026-12-15 12:19 UTC. `{"order":"{\"seq\": 0, \"kind\": \"LIST\", \"token\": \"0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab\", \"site\": \"lumen-garden-bars26.vercel.app\", \"symbol\": \"LUMEN\", \"expires\": 1799929138, \"hash\": \"0x97159fd26be36d7be01956cb900dbee42f1a34e5fdf53b4964318065c3e86e62\", \"at\": \"2026-12-15T12:19:22\", \"by\": \"0x934D4fD86fb7c757da9CBa53ce72A1545757b9BB\", \"reason\": \"lumen-garden-bars26.vercel.app presents 0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab as its LUMEN token\", \"confirmed_at\": \"2026-12-15T12:18:58\"}","listing":{"token":"0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab","site"…`

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `vouch("0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "lumen-garden-bars26.vercel.app")` | ACCEPTED / SUCCESS | {"seq": 0, "kind": "LIST", "token": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "site": "lumen-garden-bars26.vercel.app", "symbol": "LUMEN", "expires": 1799929138, "hash": "0x97159fd26be36d7be01956cb900dbee42f1a34e5fdf… | [0xf8fbc8b4…](https://explorer-studio.genlayer.com/tx/0xf8fbc8b4194a52a2bfd4e2c61ae37b2fc37f927f6df141778089f581bce6a5cb) |

## Base: attestors 1 and 2 read order 0 (LIST) on GenLayer, sign it, and queue it for 30 minutes

2026-12-15 12:19 UTC. `[{"seq":0,"kind":"LIST","state":"queued","same_hash":true}]`

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | submit(0, LIST) signed by attestors 1 + 2 -> queued | OK; same sha256 as GenLayer; ready 12:49 UTC | [0x179d5319…](https://sepolia.basescan.org/tx/0x179d5319adf444bd77d6337c963ead0488db9836cd6a396e8d5a1af2bdbf86ed) |

## Forgery 1: one key alone submits a LIST of the impostor (the v1 review's case)

2026-12-15 12:19 UTC. NotEnoughSignatures(1, 2); the impostor stays unlisted

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | submit forged LIST, one signature | reverted: `NotEnoughSignatures(1, 2)` | [0xec57c990…](https://sepolia.basescan.org/tx/0xec57c9900e5dd78fc310a4e07e55574edd370587ba7798dc8ab6e6595744c56f) |

## Forgery 2: attestors 1 and 2, compromised, queue that LIST

2026-12-15 12:19 UTC. order 1 queued, ready 2026-12-15T12:49:43.000Z; tradable: false

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | submit forged LIST, attestors 1 + 2 | OK | [0x7f02db8b…](https://sepolia.basescan.org/tx/0x7f02db8b3e4f195583958829e0e06d828027b6f85d0dac8261f10f4495a0aa82) |

## The watcher (attestor 3) compares with GenLayer and vetoes it; the hook still refuses the impostor

2026-12-15 12:19 UTC. order 1: vetoed (PoolGate has no order 1); impostor pool: NotListed(0x2148009AC1E3E55C60c0e01EF98810607F1dAbaF) from the hook

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | veto(1) by attestor 3: PoolGate has no order 1 | OK | [0x38c1c222…](https://sepolia.basescan.org/tx/0x38c1c222ef9032dd563d33411bf88ac1925ea70da3ecb41a80da3931f31b8203) |
| trader | initialize ETH/impostor LUMEN pool | reverted: `NotListed(0x2148009AC1E3E55C60c0e01EF98810607F1dAbaF) from the hook` | [0x418de9d8…](https://sepolia.basescan.org/tx/0x418de9d8d34010600969abdc93f0553ceb6f30c56e1f2e1796698837d7233a47) |

## After the delay order 0 (LIST LUMEN) is settled: same hash on both chains

2026-12-15 12:49 UTC. `[{"seq":0,"kind":"LIST","state":"applied"}]`

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | settle(0, LIST) -> applied | OK | [0x60e126b7…](https://sepolia.basescan.org/tx/0x60e126b785a90f98d554a3dc780edfb9d3e172d69b93782635ce4e1d1e2723cc) |

## Base: the ETH/LUMEN pool is created and filled through the hook

2026-12-15 12:49 UTC. canCreate: allowed

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| deployer | send 1,000 LUMEN to the trader | OK | [0x9779d4e2…](https://sepolia.basescan.org/tx/0x9779d4e2301f14bd8b93b68f17b3e7bf9bae90a91a8070eb5b47106025b28c51) |
| trader | approve liquidity router | OK | [0x280003d0…](https://sepolia.basescan.org/tx/0x280003d0915e28d92348bf658095449f010df6fe8991942263744356fcbdb307) |
| trader | approve swap router | OK | [0xcacb0c9c…](https://sepolia.basescan.org/tx/0xcacb0c9c3cee737f9b8e9b4e477a648638f7fdf034fb7b0ea419fbf4e0bad0ef) |
| trader | initialize ETH/LUMEN pool | OK | [0x55150c7e…](https://sepolia.basescan.org/tx/0x55150c7ed3a273811b94ac300220414f873fcdc19765600db7edcf7a53700ca6) |
| trader | add liquidity | OK | [0xe272b577…](https://sepolia.basescan.org/tx/0xe272b577c775b5013962d24ca4fa6f95913cf61bf090480a1861205f4e89090a) |

## Base: buying LUMEN works while it is listed

2026-12-15 12:49 UTC. bought and sold

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| trader | buy LUMEN for 0.00002 ETH | OK | [0xce82dec0…](https://sepolia.basescan.org/tx/0xce82dec08c95d588456bd0773d566786b7f43a6f4644f1e91dfda8a83ecf40e6) |
| trader | sell 0.1 LUMEN | OK | [0xa7a8ce40…](https://sepolia.basescan.org/tx/0xa7a8ce40686d91eabb3c3c3c92fa07c31e09b5b287ddf9d15c58b4d8298491d4) |

## OfficialAddress: the site's security notice warns about LUMEN, which ends the claim

2026-12-15 12:50 UTC. NOT_OFFICIAL (last reading: WARNING, the site warns about this address)

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `check("lumen-garden-bars26.vercel.app", "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "https://lumen-garden-bars26.verce…` | ACCEPTED / SUCCESS | {"site": "lumen-garden-bars26.vercel.app", "address": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "outcome": "NOT_OFFICIAL", "reason": "the site warns about this address", "role": "WARNING", "status": "NOT_OFFICIAL", "… | [0x09fc0b5d…](https://explorer-studio.genlayer.com/tx/0x09fc0b5d6d86ad332306fc7b7c6e397bf88776cce8006434e5de8ec94b701258) |

## PoolGate: recheck delists LUMEN (plain code over OfficialAddress's record)

2026-12-15 12:50 UTC. {"seq": 1, "kind": "DELIST", "token": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "site": "lumen-garden-bars26.vercel.app", "symbol": "LUMEN", "expires": 1799929138, "hash": "0x26984d3762611cf2898020ba51f6a0a77570aaa1dbb964e2aa02f2d32fe2f6c6", "at": "2026-12-15T12:50:19", "by": "0x934D4fD86fb7c757da9CBa53ce72A1545757b9BB", "reason": "lumen-garden-bars26.vercel.app's claim ended: the site warns about this address", "confirmed_at": "2026-12-15T12:18:58"}

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `recheck("0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab")` | ACCEPTED / SUCCESS | {"seq": 1, "kind": "DELIST", "token": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "site": "lumen-garden-bars26.vercel.app", "symbol": "LUMEN", "expires": 1799929138, "hash": "0x26984d3762611cf2898020ba51f6a0a77570aaa1d… | [0xe089e915…](https://explorer-studio.genlayer.com/tx/0xe089e91592e6dccdecce549310dc9ed2681c50dba532faf6c61fa5ca81029667) |

## Base: order 1 (DELIST), signed by attestors 1 and 2, applies at once (in the vetoed number)

2026-12-15 12:50 UTC. `[{"seq":1,"kind":"DELIST","state":"applied","same_hash":true}]`

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | submit(1, DELIST) signed by attestors 1 + 2 -> applied | OK; same sha256 as GenLayer | [0x1b62067e…](https://sepolia.basescan.org/tx/0x1b62067ee97d3894ed989e5dd9dd1e4573fa402508c32ef40311938e8b7ec796) |

## Base: buying LUMEN and adding liquidity are now refused; selling and leaving stay open

2026-12-15 12:50 UTC. canCreate: delisted or stale

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| trader | buy LUMEN for 0.00002 ETH | reverted: `BuyClosed(0x7B675d2d79f27FeCad22B95e15e3bc67eD9992aB) from the hook` | [0x8b2b269b…](https://sepolia.basescan.org/tx/0x8b2b269b5b94eb27a2592d97574ffea622c480e655efd5200c55bd8e5a3993a4) |
| trader | add liquidity | reverted: `NotTradable(0x7B675d2d79f27FeCad22B95e15e3bc67eD9992aB) from the hook` | [0x7ccefa92…](https://sepolia.basescan.org/tx/0x7ccefa92821386bbf0b358bedd7322a17f01419c0b55883da92a2d6ecdaade87) |
| trader | sell 0.1 LUMEN | OK | [0x17b799c2…](https://sepolia.basescan.org/tx/0x17b799c244ed9b3ee822c478bc2e48f37032b09907034188c8f91215574874f0) |
| trader | remove liquidity | OK | [0xed3f5c0f…](https://sepolia.basescan.org/tx/0xed3f5c0f574352edb87436c4468382d370aee73705042fe769c64e4b779df316) |

## PoolGate: a fresh vouch is refused while the site's claim stays ended

2026-12-15 12:50 UTC. lumen-garden-bars26.vercel.app's claim on 0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab is NOT_OFFICIAL in OfficialAddress (the site warns about this address)

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `vouch("0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "lumen-garden-bars26.vercel.app")` | ACCEPTED / ERROR | lumen-garden-bars26.vercel.app's claim on 0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab is NOT_OFFICIAL in OfficialAddress (the site warns about this address) | [0x4773b15c…](https://explorer-studio.genlayer.com/tx/0x4773b15cc227da4c05d264f3b9947a58359aa95ff8788962d51e63f6bc799a66) |

## both chains: every order hashes the same text

2026-12-15 12:50 UTC. `[{"seq":0,"kind":"LIST","genlayer":"0x97159fd26be36d7be01956cb900dbee42f1a34e5fdf53b4964318065c3e86e62","base":"0x97159fd26be36d7be01956cb900dbee42f1a34e5fdf53b4964318065c3e86e62","same":true},{"seq":1,"kind":"DELIST","genlayer":"0x26984d3762611cf2898020ba51f6a0a77570aaa1dbb964e2aa02f2d32fe2f6c6","base":"0x26984d3762611cf2898020ba51f6a0a77570aaa1dbb964e2aa02f2d32fe2f6c6","same":true}]`

## Totals

PoolGate `stats()` after the run: tokens 1, listed 0, orders 2.
