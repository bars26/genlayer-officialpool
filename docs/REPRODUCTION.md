# Live run

Run by `scripts/demo.mjs` with throwaway accounts on two test networks: GenLayer Studio and Base Sepolia.
**scout** reads pages and calls PoolGate; **attestor1** and **attestor2** read each order on GenLayer and sign its sha256;
**attestor3** confirms what matches GenLayer and vetoes what does not; **relayer** only sends signed orders and settles them (gas, no
say); **trader** creates and trades pools; **deployer** made the demo tokens. In this demo one person holds all three
attestor keys; the contract enforces the threshold whoever holds them.

- PoolGate (GenLayer Studio): [`0xF979D5668cF6EFB15872F7EA43c24E220BCBdaE1`](https://explorer-studio.genlayer.com/address/0xF979D5668cF6EFB15872F7EA43c24E220BCBdaE1). Check its code: `node scripts/verify-code.mjs 0xF979D5668cF6EFB15872F7EA43c24E220BCBdaE1`.
- OfficialAddress v1.1 (GenLayer Studio): [`0x4704D6321Ae2E8aF57a2587138fA510f8a2f86bF`](https://explorer-studio.genlayer.com/address/0x4704D6321Ae2E8aF57a2587138fA510f8a2f86bF) ([source](https://github.com/bars26/genlayer-officialaddress)).
- OfficialRegistry (Base Sepolia): [`0xa236a717d8b399949fe1ce58140011609621a664`](https://sepolia.basescan.org/address/0xa236a717d8b399949fe1ce58140011609621a664): 2 of 3 attestors (`0x42f02B1e8ADbAA629B8B334BE65b866455440eeb`, `0x999f9faC3a9d7229D048Da5eCc8010E19cCDe63F`, `0xB50CA894c5Ffc845e979C4e280c48d4fEa2Cd97C`) must sign; a LIST or REFRESH waits 30 minutes and settles only with the confirmation of an attestor that did not queue it; any one attestor can veto it.
- OfficialPoolHook (Base Sepolia): [`0x98B422FbDB1afFF2E6C9122CA1f05FEB5C4B6880`](https://sepolia.basescan.org/address/0x98B422FbDB1afFF2E6C9122CA1f05FEB5C4B6880) (CREATE2 salt `0x00000000000000000000000000000000000000000000000000000000000188d6`, flags 0x2880).
- Uniswap v4 PoolManager (Base Sepolia): [`0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408`](https://sepolia.basescan.org/address/0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408).
- LUMEN: [`0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab`](https://sepolia.basescan.org/address/0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab); the impostor with the same name and symbol: [`0x2148009ac1e3e55c60c0e01ef98810607f1dabaf`](https://sepolia.basescan.org/address/0x2148009ac1e3e55c60c0e01ef98810607f1dabaf).
- The demo project's site: [lumen-garden-bars26.vercel.app](https://lumen-garden-bars26.vercel.app/token.html).

The run comes from [`demo-run.json`](demo-run.json).

## OfficialAddress: the Lumen Garden token page presents LUMEN as the site's own

2026-12-23 03:58 UTC. OFFICIAL (last reading: OFFICIAL, the site presents the address as its own)

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `check("lumen-garden-bars26.vercel.app", "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "https://lumen-garden-bars26.verce…` | ACCEPTED / SUCCESS | {"site": "lumen-garden-bars26.vercel.app", "address": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "outcome": "OFFICIAL", "reason": "the site presents the address as its own", "role": "OFFICIAL", "status": "OFFICIAL", "… | [0xb2af0481…](https://explorer-studio.genlayer.com/tx/0xb2af0481e85bd5801b100e672a8604111e7f04b9e3cace830958deb657a3b442) |

## PoolGate: the impostor (same name and symbol) has no claim, so it cannot be listed

2026-12-23 03:58 UTC. OfficialAddress has no record of 0x2148009ac1e3e55c60c0e01ef98810607f1dabaf on lumen-garden-bars26.vercel.app: check a page of the site there first

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `vouch("0x2148009ac1e3e55c60c0e01ef98810607f1dabaf", "lumen-garden-bars26.vercel.app")` | ACCEPTED / ERROR | OfficialAddress has no record of 0x2148009ac1e3e55c60c0e01ef98810607f1dabaf on lumen-garden-bars26.vercel.app: check a page of the site there first | [0x99e8ce04…](https://explorer-studio.genlayer.com/tx/0x99e8ce04788c5bc4603d780e6b930c981e2a525853f5e1e5cfdc354e53459418) |

## Base: a pool for the impostor is refused by the hook

2026-12-23 03:58 UTC. canCreate: not listed by PoolGate; initialize reverted with NotListed(0x2148009AC1E3E55C60c0e01EF98810607F1dAbaF) from the hook

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| trader | initialize ETH/impostor LUMEN pool | reverted: `NotListed(0x2148009AC1E3E55C60c0e01EF98810607F1dAbaF) from the hook` | [0x7e5a2751…](https://sepolia.basescan.org/tx/0x7e5a27517e6008f532c1012ef83e82185544a56fd3280910b9be5e55872a77ca) |

## PoolGate: validators read LUMEN from Base and the site's passage, and list it

2026-12-23 03:59 UTC. `{"order":"{\"seq\": 0, \"kind\": \"LIST\", \"token\": \"0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab\", \"site\": \"lumen-garden-bars26.vercel.app\", \"symbol\": \"LUMEN\", \"expires\": 1800590280, \"hash\": \"0xc37fb942a8c5424007352c90ccc827035eccdc12f22acdac29be9bce571f73be\", \"at\": \"2026-12-23T03:58:44\", \"by\": \"0x934D4fD86fb7c757da9CBa53ce72A1545757b9BB\", \"reason\": \"lumen-garden-bars26.vercel.app presents 0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab as its LUMEN token\", \"confirmed_at\": \"2026-12-23T03:58:00\"}","listing":{"token":"0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab","site"…`

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `vouch("0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "lumen-garden-bars26.vercel.app")` | ACCEPTED / SUCCESS | {"seq": 0, "kind": "LIST", "token": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "site": "lumen-garden-bars26.vercel.app", "symbol": "LUMEN", "expires": 1800590280, "hash": "0xc37fb942a8c5424007352c90ccc827035eccdc12f22… | [0x6c1636c0…](https://explorer-studio.genlayer.com/tx/0x6c1636c04e36d3565c09b53ba01f0f190c068dcc87caf2738d6b0c01f0cbc473) |

## Base: attestors 1 and 2 read order 0 (LIST) on GenLayer, sign it, and queue it for 30 minutes

2026-12-23 03:59 UTC. `[{"seq":0,"kind":"LIST","state":"queued","same_hash":true}]`

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | submit(0, LIST) signed by attestors 1 + 2 -> queued | OK; same sha256 as GenLayer; ready 04:29 UTC | [0x159ed110…](https://sepolia.basescan.org/tx/0x159ed1104518934bfda318e4682f62de35a25d091e4c639f980721cfe9f97e22) |

## Forgery 1: one key alone submits a LIST of the impostor (the v1 review's case)

2026-12-23 03:59 UTC. NotEnoughSignatures(1, 2); the impostor stays unlisted

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | submit forged LIST, one signature | reverted: `NotEnoughSignatures(1, 2)` | [0x2fa6a1f8…](https://sepolia.basescan.org/tx/0x2fa6a1f8f17af8bee5338d41b4d5c7a0cc1463eb3a22bcddf2bfb11779533c95) |

## Forgery 2: attestors 1 and 2, compromised, queue that LIST

2026-12-23 03:59 UTC. order 1 queued, ready 2026-12-23T04:29:07.000Z; tradable: false

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | submit forged LIST, attestors 1 + 2 | OK | [0x9219ff92…](https://sepolia.basescan.org/tx/0x9219ff924938ec4fcf1724a311ee9ccf1c9f5cc3b1ba432fe0075a17576d8880) |

## After the delay attestor 3 confirms order 0 (LIST LUMEN) and it is settled: same hash on both chains

2026-12-23 04:29 UTC. `[{"seq":0,"kind":"LIST","state":"applied"}]`

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | settle(0, LIST) -> applied | OK | [0x3159fae4…](https://sepolia.basescan.org/tx/0x3159fae44cc45355757f754f12ebf01b22e453a4a1d8d1f2c5dee83eb41a402e) |

## Attestor 3 has said nothing about the forged LIST: after the delay it still cannot be settled

2026-12-23 04:29 UTC. BadSignature(); ConfirmerSignedTheQueue(0x42f02B1e8ADbAA629B8B334BE65b866455440eeb); impostor tradable: false; its pool: NotListed(0x2148009AC1E3E55C60c0e01EF98810607F1dAbaF) from the hook

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | settle forged LIST, no confirmation | reverted: `BadSignature()` | [0x5e8eb7c7…](https://sepolia.basescan.org/tx/0x5e8eb7c7202f9120da66072ec4d3c77f1e910a68d325d670984b96e4769d5405) |
| relayer | settle forged LIST, confirmed by attestor 1, which queued it | reverted: `ConfirmerSignedTheQueue(0x42f02B1e8ADbAA629B8B334BE65b866455440eeb)` | [0xefd0f42b…](https://sepolia.basescan.org/tx/0xefd0f42bf020d5156b2d6296dc632e3d14077a92ac79201beb37d6bc7b4d4169) |
| trader | initialize ETH/impostor LUMEN pool | reverted: `NotListed(0x2148009AC1E3E55C60c0e01EF98810607F1dAbaF) from the hook` | [0x52370429…](https://sepolia.basescan.org/tx/0x52370429becdb661fa9d14da45fe60c6cdcc56388a326be153624c4f40c31b30) |

## Attestor 3 comes back, compares with GenLayer, and vetoes the forged LIST, long after its delay

2026-12-23 04:29 UTC. order 1: vetoed (PoolGate has no order 1)

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | veto(1) by attestor 3: PoolGate has no order 1 | OK | [0xced1bcf3…](https://sepolia.basescan.org/tx/0xced1bcf36ad5ccbfd17eab2f0c891f2d314676c1ee7357eb10281e7088fbee80) |

## Base: the ETH/LUMEN pool is created and filled through the hook

2026-12-23 04:29 UTC. canCreate: allowed

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| deployer | send 1,000 LUMEN to the trader | OK | [0xedb1e251…](https://sepolia.basescan.org/tx/0xedb1e2513e2e72022f89b6142ff3499672e382740edd1b6d116b49ca658dbbe0) |
| trader | approve liquidity router | OK | [0xbde4af49…](https://sepolia.basescan.org/tx/0xbde4af4938b4af654250d082fdae9ff4afd442eed9e53143c9ee54e1a942d55c) |
| trader | approve swap router | OK | [0x9d3eb965…](https://sepolia.basescan.org/tx/0x9d3eb96509791696fd5af964edad0df0082298b366d397e86317b698450f76c6) |
| trader | initialize ETH/LUMEN pool | OK | [0x67f41e14…](https://sepolia.basescan.org/tx/0x67f41e145b76623ab1866ff247548acee9a1c6daf2d30d83579c39454195c1c6) |
| trader | add liquidity | OK | [0x4c2f0363…](https://sepolia.basescan.org/tx/0x4c2f0363230ffa3d3df3efe7d29b71a38fb4f69cdd22f7ffe4ba093e2cd3b18d) |

## Base: buying LUMEN works while it is listed

2026-12-23 04:29 UTC. bought and sold

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| trader | buy LUMEN for 0.00002 ETH | OK | [0x91e95cc9…](https://sepolia.basescan.org/tx/0x91e95cc92a51dd58c1e340babf5bd28b3249bdc45971bd01b0487d41703d81b4) |
| trader | sell 0.1 LUMEN | OK | [0xa3059c71…](https://sepolia.basescan.org/tx/0xa3059c71b0828aba70fa0013e91f82b9e601c31bb546cdbd9fa3b9372bafbfc8) |

## OfficialAddress: the site's security notice warns about LUMEN, which ends the claim

2026-12-23 04:29 UTC. NOT_OFFICIAL (last reading: WARNING, the site warns about this address)

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `check("lumen-garden-bars26.vercel.app", "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "https://lumen-garden-bars26.verce…` | ACCEPTED / SUCCESS | {"site": "lumen-garden-bars26.vercel.app", "address": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "outcome": "NOT_OFFICIAL", "reason": "the site warns about this address", "role": "WARNING", "status": "NOT_OFFICIAL", "… | [0xa38a11a0…](https://explorer-studio.genlayer.com/tx/0xa38a11a087c8651e524dc0324063c54384ccfd262cd37d043d0164b80f029547) |

## PoolGate: recheck delists LUMEN (plain code over OfficialAddress's record)

2026-12-23 04:30 UTC. {"seq": 1, "kind": "DELIST", "token": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "site": "lumen-garden-bars26.vercel.app", "symbol": "LUMEN", "expires": 1800590280, "hash": "0xa35420df1ddb24c4e6a2e58b0f716b9b8dfc8d2dd323903ece5efb5884c752a5", "at": "2026-12-23T04:29:54", "by": "0x934D4fD86fb7c757da9CBa53ce72A1545757b9BB", "reason": "lumen-garden-bars26.vercel.app's claim ended: the site warns about this address", "confirmed_at": "2026-12-23T03:58:00"}

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `recheck("0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab")` | ACCEPTED / SUCCESS | {"seq": 1, "kind": "DELIST", "token": "0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "site": "lumen-garden-bars26.vercel.app", "symbol": "LUMEN", "expires": 1800590280, "hash": "0xa35420df1ddb24c4e6a2e58b0f716b9b8dfc8d2dd… | [0xbf47462a…](https://explorer-studio.genlayer.com/tx/0xbf47462a101da1d965525176efa3fb83fa929a78fb844b2c479e819f94b32289) |

## Base: order 1 (DELIST), signed by attestors 1 and 2, applies at once (in the vetoed number)

2026-12-23 04:30 UTC. `[{"seq":1,"kind":"DELIST","state":"applied","same_hash":true}]`

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| relayer | submit(1, DELIST) signed by attestors 1 + 2 -> applied | OK; same sha256 as GenLayer | [0x6e82f997…](https://sepolia.basescan.org/tx/0x6e82f9972e76b3904828573db2be111a225ad7640a09b694a4207de27983ca93) |

## Base: buying LUMEN and adding liquidity are now refused; selling and leaving stay open

2026-12-23 04:30 UTC. canCreate: delisted or stale

Base Sepolia:

| Who | Call | Result | Transaction |
|---|---|---|---|
| trader | buy LUMEN for 0.00002 ETH | reverted: `BuyClosed(0x7B675d2d79f27FeCad22B95e15e3bc67eD9992aB) from the hook` | [0xeaeafe5f…](https://sepolia.basescan.org/tx/0xeaeafe5f37e40a61d2063de534b12284a6086bbf4359ac5c3cf81862cc0c1020) |
| trader | add liquidity | reverted: `NotTradable(0x7B675d2d79f27FeCad22B95e15e3bc67eD9992aB) from the hook` | [0x055382fe…](https://sepolia.basescan.org/tx/0x055382fed204171d4b3d76f972ff22ff2d808a654c68d54cf4ea70b438ae1c36) |
| trader | sell 0.1 LUMEN | OK | [0xcc12884a…](https://sepolia.basescan.org/tx/0xcc12884ab2edac08d05cfd8f01c8bc944da8378bece7ae901f25c6c370cf6e28) |
| trader | remove liquidity | OK | [0x72bc4238…](https://sepolia.basescan.org/tx/0x72bc4238bcd11909fbe42eec431aa1ddf633c9b21d88d5289cfff776820fb7bc) |

## PoolGate: a fresh vouch is refused while the site's claim stays ended

2026-12-23 04:30 UTC. lumen-garden-bars26.vercel.app's claim on 0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab is NOT_OFFICIAL in OfficialAddress (the site warns about this address)

GenLayer Studio:

| Who | Call | Status | Result | Transaction |
|---|---|---|---|---|
| scout | `vouch("0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab", "lumen-garden-bars26.vercel.app")` | ACCEPTED / ERROR | lumen-garden-bars26.vercel.app's claim on 0x7b675d2d79f27fecad22b95e15e3bc67ed9992ab is NOT_OFFICIAL in OfficialAddress (the site warns about this address) | [0x05928d1a…](https://explorer-studio.genlayer.com/tx/0x05928d1ac89a8bfb278ac9105bac8dec49f58aab6ee3e354ec89f1f5c026856c) |

## both chains: every order hashes the same text

2026-12-23 04:30 UTC. `[{"seq":0,"kind":"LIST","genlayer":"0xc37fb942a8c5424007352c90ccc827035eccdc12f22acdac29be9bce571f73be","base":"0xc37fb942a8c5424007352c90ccc827035eccdc12f22acdac29be9bce571f73be","same":true},{"seq":1,"kind":"DELIST","genlayer":"0xa35420df1ddb24c4e6a2e58b0f716b9b8dfc8d2dd323903ece5efb5884c752a5","base":"0xa35420df1ddb24c4e6a2e58b0f716b9b8dfc8d2dd323903ece5efb5884c752a5","same":true}]`

## Totals

PoolGate `stats()` after the run: tokens 1, listed 0, orders 2.
