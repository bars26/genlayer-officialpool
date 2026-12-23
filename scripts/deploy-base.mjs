// Deploys the Base Sepolia side: OfficialRegistry (three attestors, two must sign, LIST and REFRESH wait 30 minutes
// and need the third's confirmation),
// OfficialPoolHook (at a CREATE2 address whose low bits are the
// hook's permission flags, as Uniswap v4 requires), and the demo tokens: LUMEN, which the demo project's website
// presents, and an impostor with the same name and symbol.
//
//   (cd evm && forge build) && node scripts/deploy-base.mjs
//   node scripts/deploy.mjs contracts/pool_gate.py <OfficialAddress> <registry>   (PoolGate on Studio)
//   node scripts/deploy-base.mjs --gate <PoolGate address>
//   WHY="…" node scripts/deploy-base.mjs --new    (a new registry and hook; the current ones become superseded)

import { concat, encodeDeployData, getContractAddress, keccak256, pad, toHex } from "viem";
import { artifact, deployments, keys, pub, saveDeployment, wallet, CREATE2_PROXY, POOL_MANAGER, USDC, EXPLORER } from "./base.mjs";

const FLAGS = (1n << 13n) | (1n << 11n) | (1n << 7n); // beforeInitialize, beforeAddLiquidity, beforeSwap
const ALL_FLAGS = (1n << 14n) - 1n;
const deployer = wallet("deployer");
const d = deployments();

async function deploy(name, args) {
  const { abi, bytecode } = artifact(name);
  const hash = await deployer.deployContract({ abi, bytecode, args });
  const r = await pub.waitForTransactionReceipt({ hash });
  console.log(`${name.padEnd(18)} ${r.contractAddress}  ${EXPLORER}/tx/${hash}`);
  return r.contractAddress;
}

const DELAY = 1800n;
if (process.argv[2] === "--gate") {
  const { abi } = artifact("OfficialRegistry");
  const hash = await deployer.writeContract({ address: d.registry, abi, functionName: "setGate", args: [process.argv[3]] });
  await pub.waitForTransactionReceipt({ hash });
  console.log("setGate", process.argv[3], hash);
  saveDeployment({ gate: process.argv[3], gate_tx: hash });
  process.exit(0);
}
if (process.argv[2] === "--new") {
  if (!process.env.WHY) throw new Error("WHY: say why the current contracts are superseded");
  const superseded = [...(d.superseded ?? []), { registry: d.registry, hook: d.hook, gate: d.gate, why: process.env.WHY }];
  saveDeployment({ superseded, registry: undefined, hook: undefined, hook_salt: undefined, gate: undefined, gate_tx: undefined });
  for (const k of ["registry", "hook", "gate"]) delete d[k];
}
const attestors = ["attestor1", "attestor2", "attestor3"].map((n) => keys[n].address);
const registry = d.registry ?? (await deploy("OfficialRegistry", [attestors, 2, DELAY, ""]));
saveDeployment({ registry, attestors, threshold: 2, delay_seconds: Number(DELAY), submitter: keys.relayer.address });

if (!d.hook) {
  const { abi, bytecode } = artifact("OfficialPoolHook");
  const initCode = encodeDeployData({ abi, bytecode, args: [POOL_MANAGER, registry, USDC] });
  const bytecodeHash = keccak256(initCode); // once: hashing it for every salt took minutes
  let salt, hook;
  for (let i = 0n; ; i++) {
    salt = pad(toHex(i), { size: 32 });
    hook = getContractAddress({ opcode: "CREATE2", from: CREATE2_PROXY, salt, bytecodeHash });
    if ((BigInt(hook) & ALL_FLAGS) === FLAGS) break;
  }
  const hash = await deployer.sendTransaction({ to: CREATE2_PROXY, data: concat([salt, initCode]) });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success" || (await pub.getCode({ address: hook })) === undefined) throw new Error("hook deploy failed");
  console.log(`OfficialPoolHook   ${hook}  salt ${BigInt(salt)}  ${EXPLORER}/tx/${hash}`);
  saveDeployment({ hook, hook_salt: salt, base_asset: USDC });
}

const supply = 10n ** 24n; // one million, 18 decimals
if (!d.lumen) saveDeployment({ lumen: await deploy("DemoToken", ["Lumen", "LUMEN", supply]) });
if (!d.impostor) saveDeployment({ impostor: await deploy("DemoToken", ["Lumen", "LUMEN", supply]) });
console.log(JSON.stringify(deployments(), null, 2));
