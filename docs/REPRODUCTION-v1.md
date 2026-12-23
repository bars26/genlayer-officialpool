# Live run

Run by `scripts/demo.mjs` with throwaway accounts on two test networks: GenLayer Studio and Base Sepolia.
**scout** reads pages and calls PoolGate; **relayer** applies orders on Base; **trader** creates and trades pools; **deployer** made the demo tokens.

- PoolGate (GenLayer Studio): [`0x2450f71b687a8BE9A3eA58D948dc24a853778EC2`](https://explorer-studio.genlayer.com/address/0x2450f71b687a8BE9A3eA58D948dc24a853778EC2). Check its code: `node scripts/verify-code.mjs 0x2450f71b687a8BE9A3eA58D948dc24a853778EC2`.
- OfficialAddress v1.1 (GenLayer Studio): [`0x4704D6321Ae2E8aF57a2587138fA510f8a2f86bF`](https://explorer-studio.genlayer.com/address/0x4704D6321Ae2E8aF57a2587138fA510f8a2f86bF) ([source](https://github.com/bars26/genlayer-officialaddress)).
- OfficialRegistry (Base Sepolia): [`0x2939a69a183250b1b25835c56d408fb5a4c6100d`](https://sepolia.basescan.org/address/0x2939a69a183250b1b25835c56d408fb5a4c6100d), relayer `0x8bAa3162a035f5257Aa74Dba85c81e5613F4d9f7`.
- OfficialPoolHook (Base Sepolia): [`0x844E450B4f90483F61d98e5c66453DA73b8CA880`](https://sepolia.basescan.org/address/0x844E450B4f90483F61d98e5c66453DA73b8CA880) (CREATE2 salt `0x00000000000000000000000000000000000000000000000000000000000021db`, flags 0x2880).
- Uniswap v4 PoolManager (Base Sepolia): [`0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408`](https://sepolia.basescan.org/address/0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408).
- LUMEN: [`0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab`](https://sepolia.basescan.org/address/0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab); the impostor with the same name and symbol: [`0x2148009ac1e3e55c60c0e01ef98810607f1dabaf`](https://sepolia.basescan.org/address/0x2148009ac1e3e55c60c0e01ef98810607f1dabaf).
- The demo project's site: [lumen-garden-bars26.vercel.app](https://lumen-garden-bars26.vercel.app/token.html).

The run comes from [`demo-run-v1.json`](demo-run-v1.json).

## OfficialAddress: the Lumen Garden token page presents LUMEN as the site's own

2026-12-14 10:50 UTC. OFFICIAL (last reading: OFFICIAL, the site presents the address as its own)

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `check("lumen-garden-bars26.vercel.app", "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "https://lumen-garden-bars26.verce…` | ACCEPTED / SUCCESS | {"site": "lumen-garden-bars26.vercel.app", "address": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "outcome": "OFFICIAL", "reason": "the site presents the address as its own", "role": "OFFICIAL", "status": "OFFICIAL", "… | [0x9946536e…](https://explorer-studio.genlayer.com/tx/0x9946536e8ef53b9ebd256bbdf7a88e6e6afd8c52b8bfe3c87381f56ab64bd34b) |

## PoolGate: the impostor (same name and symbol) has no claim, so it cannot be listed

2026-12-14 10:51 UTC. OfficialAddress has no record of 0x2148009ac1e3e55c60c0e01ef98810607f1dabaf on lumen-garden-bars26.vercel.app: check a page of the site there first

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `vouch("0x2148009ac1e3e55c60c0e01ef98810607f1dabaf", "lumen-garden-bars26.vercel.app")` | ACCEPTED / ERROR | OfficialAddress has no record of 0x2148009ac1e3e55c60c0e01ef98810607f1dabaf on lumen-garden-bars26.vercel.app: check a page of the site there first | [0xfaa9e952…](https://explorer-studio.genlayer.com/tx/0xfaa9e952bec5046262ff3951358d17206b84e7d38d781c8c442a02b2565b8d3e) |

## Base: a pool for the impostor is refused by the hook

2026-12-14 10:51 UTC. canCreate: not listed by PoolGate; initialize reverted with NotListed(0x2148009AC1E3E55C60c0e01EF98810607F1dAbaF) from the hook

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| trader | initialize ETH/impostor LUMEN pool | reverted: `NotListed(0x2148009AC1E3E55C60c0e01EF98810607F1dAbaF) from the hook` | [0x9fb03132…](https://sepolia.basescan.org/tx/0x9fb03132846a6b90748ae8ff3325fd53e36a674ce0479e4946f61b48fa9fa0c1) |

## PoolGate: validators read LUMEN from Base and the site's passage, and list it

2026-12-14 10:51 UTC. `{"order":"{\"seq\": 0, \"kind\": \"LIST\", \"token\": \"0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab\", \"site\": \"lumen-garden-bars26.vercel.app\", \"symbol\": \"LUMEN\", \"expires\": 1799837439, \"hash\": \"0x3878da59a272af0d676cf19b13453a2872798b989f4178a47faa24e39f65f016\", \"at\": \"2026-12-14T10:51:04\", \"by\": \"0x934D4fD86fb7c757da9CBa53ce72A1545757b9BB\", \"reason\": \"lumen-garden-bars26.vercel.app presents 0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab as its LUMEN token\", \"confirmed_at\": \"2026-12-14T10:50:39\"}","listing":{"token":"0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab","site"…`

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `vouch("0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "lumen-garden-bars26.vercel.app")` | ACCEPTED / SUCCESS | {"seq": 0, "kind": "LIST", "token": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "site": "lumen-garden-bars26.vercel.app", "symbol": "LUMEN", "expires": 1799837439, "hash": "0x3878da59a272af0d676cf19b13453a2872798b989f4… | [0x0a9a7b53…](https://explorer-studio.genlayer.com/tx/0x0a9a7b53e26935b38d8543846cd0eecf5e337d5beedf758a13bb3696e6148637) |

## relay: order 0 (LIST) reaches OfficialRegistry on Base, same hash on both chains

2026-12-14 10:52 UTC. `[{"seq":0,"kind":"LIST","token":"0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab","base_tx":"0x1f6f38cde67961a8a1eaba2ce0d85958a25a3a97a89ac200bd4693974095a5ea","genlayer_hash":"0x3878da59a272af0d676cf19b13453a2872798b989f4178a47faa24e39f65f016","base_hash":"0x3878da59a272af0d676cf19b13453a2872798b989f4178a47faa24e39f65f016","same":true,"refused":""}]`

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | applyOrder(0, LIST) | OK | [0x1f6f38cd…](https://sepolia.basescan.org/tx/0x1f6f38cde67961a8a1eaba2ce0d85958a25a3a97a89ac200bd4693974095a5ea) |

## Base: the ETH/LUMEN pool is created and filled through the hook

2026-12-14 10:52 UTC. canCreate: allowed

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| deployer | send 1,000 LUMEN to the trader | OK | [0x8279016c…](https://sepolia.basescan.org/tx/0x8279016c52476186bf987fe631d1daed69b497c6699a095dc4ae80aef35fd7e3) |
| trader | approve liquidity router | OK | [0x7f4e8aca…](https://sepolia.basescan.org/tx/0x7f4e8aca447ca90e6b72a56bf56ddb3fc37d5459e047e0b8bb00d6e5a889c152) |
| trader | approve swap router | OK | [0xb9364646…](https://sepolia.basescan.org/tx/0xb9364646bef3b919198fd358a874edc57ba70b978fd1d40f8639f699735efe47) |
| trader | initialize ETH/LUMEN pool | OK | [0xf90d1dbf…](https://sepolia.basescan.org/tx/0xf90d1dbf0b1c6b4db9a116f6a6b366c35dcd55bc5a17f4bbe002aa71e90b1b62) |
| trader | add liquidity | OK | [0xe2637850…](https://sepolia.basescan.org/tx/0xe26378502aa87b949b417104104175f9ef13f1287c017d89ddcf3e4b3ac81d71) |

## Base: buying LUMEN works while it is listed

2026-12-14 10:52 UTC. bought and sold

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| trader | buy LUMEN for 0.00002 ETH | OK | [0xb20917d5…](https://sepolia.basescan.org/tx/0xb20917d5fb776d5bb0ef30084fdbbfdcffb004cc5274f4c352d984ce8abcb464) |
| trader | sell 0.1 LUMEN | OK | [0x135e7b15…](https://sepolia.basescan.org/tx/0x135e7b1557aa5f641da38bb170725b880c88da3164a11b4caae5569759e85d00) |

## OfficialAddress: the site's security notice warns about LUMEN, which ends the claim

2026-12-14 11:01 UTC. NOT_OFFICIAL (last reading: WARNING, the site warns about this address)

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `check("lumen-garden-bars26.vercel.app", "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "https://lumen-garden-bars26.verce…` | ACCEPTED / SUCCESS | {"site": "lumen-garden-bars26.vercel.app", "address": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "outcome": "NOT_OFFICIAL", "reason": "the site warns about this address", "role": "WARNING", "status": "NOT_OFFICIAL", "… | [0xfdc0cac1…](https://explorer-studio.genlayer.com/tx/0xfdc0cac1cbea280831b37a0a0c48dcc551efcbf47b1cfcd9f0e838e5279ec87f) |

## PoolGate: recheck delists LUMEN (plain code over OfficialAddress's record)

2026-12-14 11:01 UTC. {"seq": 1, "kind": "DELIST", "token": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "site": "lumen-garden-bars26.vercel.app", "symbol": "LUMEN", "expires": 1799837439, "hash": "0x595437c64c9357a8b8bf39beb3ba10df30524beec9851eb83160ba7526845f94", "at": "2026-12-14T11:01:23", "by": "0x934D4fD86fb7c757da9CBa53ce72A1545757b9BB", "reason": "lumen-garden-bars26.vercel.app's claim ended: the site warns about this address", "confirmed_at": "2026-12-14T10:50:39"}

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `recheck("0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab")` | ACCEPTED / SUCCESS | {"seq": 1, "kind": "DELIST", "token": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "site": "lumen-garden-bars26.vercel.app", "symbol": "LUMEN", "expires": 1799837439, "hash": "0x595437c64c9357a8b8bf39beb3ba10df30524beec… | [0xf62d7848…](https://explorer-studio.genlayer.com/tx/0xf62d7848a0fdb38f7779e9b14e4bf994fb92f477d30d153a1a871260a3e6e708) |

## relay: order 1 (DELIST) reaches Base

2026-12-14 11:01 UTC. `[{"seq":1,"kind":"DELIST","token":"0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab","base_tx":"0xa9c373f4ff22558db8b3e5f36f18a868a2f045f730dee1708fce398471950fe4","genlayer_hash":"0x595437c64c9357a8b8bf39beb3ba10df30524beec9851eb83160ba7526845f94","base_hash":"0x595437c64c9357a8b8bf39beb3ba10df30524beec9851eb83160ba7526845f94","same":true,"refused":""}]`

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | applyOrder(1, DELIST) | OK | [0xa9c373f4…](https://sepolia.basescan.org/tx/0xa9c373f4ff22558db8b3e5f36f18a868a2f045f730dee1708fce398471950fe4) |

## Base: buying LUMEN and adding liquidity are now refused; selling and leaving stay open

2026-12-14 11:01 UTC. canCreate: delisted or stale

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| trader | buy LUMEN for 0.00002 ETH | reverted: `BuyClosed(0x7B675d2d79f27FeCad22B95e15e3bc67eD9992aB) from the hook` | [0x8d890892…](https://sepolia.basescan.org/tx/0x8d8908923b26e423d8d85c4b4f95d09eadd74bc0631e1521614093695f41fc0e) |
| trader | add liquidity | reverted: `NotTradable(0x7B675d2d79f27FeCad22B95e15e3bc67eD9992aB) from the hook` | [0xaa09acc8…](https://sepolia.basescan.org/tx/0xaa09acc860cae45e60505230577896ef6526faa95d378bb82cdc9cc31934d1c9) |
| trader | sell 0.1 LUMEN | OK | [0x84552a4a…](https://sepolia.basescan.org/tx/0x84552a4a82c0fc9a546f2c6f1015eede878d1ddce76e7f90e56eb338265d1339) |
| trader | remove liquidity | OK | [0x16e81f95…](https://sepolia.basescan.org/tx/0x16e81f951f8c3d3d60f0d1334aaab9377da5140c8d9e217119ddda637b08f2e7) |

## PoolGate: a fresh vouch is refused while the site's claim stays ended

2026-12-14 11:01 UTC. lumen-garden-bars26.vercel.app's claim on 0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab is NOT_OFFICIAL in OfficialAddress (the site warns about this address)

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `vouch("0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "lumen-garden-bars26.vercel.app")` | ACCEPTED / ERROR | lumen-garden-bars26.vercel.app's claim on 0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab is NOT_OFFICIAL in OfficialAddress (the site warns about this address) | [0x2fc9bf5d…](https://explorer-studio.genlayer.com/tx/0x2fc9bf5d876dc1506fc729abdfd1d167a209f15545f375d652746cb01d0e62ab) |

## both chains: every order hashes the same text

2026-12-14 11:01 UTC. `[{"seq":0,"kind":"LIST","genlayer":"0x3878da59a272af0d676cf19b13453a2872798b989f4178a47faa24e39f65f016","base":"0x3878da59a272af0d676cf19b13453a2872798b989f4178a47faa24e39f65f016","same":true},{"seq":1,"kind":"DELIST","genlayer":"0x595437c64c9357a8b8bf39beb3ba10df30524beec9851eb83160ba7526845f94","base":"0x595437c64c9357a8b8bf39beb3ba10df30524beec9851eb83160ba7526845f94","same":true}]`

## Totals

PoolGate `stats()` after the run: tokens 1, listed 0, orders 2.
