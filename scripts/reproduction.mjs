// Writes docs/REPRODUCTION.md from docs/demo-run.json (written by scripts/demo.mjs).
//   node scripts/reproduction.mjs
import { readFileSync, writeFileSync } from "fs";

const run = JSON.parse(readFileSync(new URL("../docs/demo-run.json", import.meta.url), "utf8"));
const d = run.deployments;
const GL = "https://explorer-studio.genlayer.com";
const BS = "https://sepolia.basescan.org";
const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ");
const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);
const gtx = (h) => (h ? `[${h.slice(0, 10)}…](${GL}/tx/${h})` : "");
const btx = (h) => (h ? `[${h.slice(0, 10)}…](${BS}/tx/${h})` : "");
const gad = (a) => `[\`${a}\`](${GL}/address/${a})`;
const bad = (a) => `[\`${a}\`](${BS}/address/${a})`;
const note = (n) => (n == null ? "" : typeof n === "string" ? n : "`" + cut(JSON.stringify(n), 600) + "`");

const out = ["# Live run", ""];
out.push(
  "Run by `scripts/demo.mjs` with throwaway accounts on two test networks: GenLayer Studio and Base Sepolia.",
  "**scout** reads pages and calls PoolGate; **attestor1** and **attestor2** read each order on GenLayer and sign its sha256;",
  "**attestor3** confirms what matches GenLayer and vetoes what does not; **relayer** only sends signed orders and settles them (gas, no",
  "say); **trader** creates and trades pools; **deployer** made the demo tokens. In this demo one person holds all three",
  "attestor keys; the contract enforces the threshold whoever holds them.",
  "",
  `- PoolGate (GenLayer Studio): ${gad(d.gate)}. Check its code: \`node scripts/verify-code.mjs ${d.gate}\`.`,
  `- OfficialAddress v1.1 (GenLayer Studio): ${gad(d.official_address)} ([source](https://github.com/bars26/genlayer-officialaddress)).`,
  `- OfficialRegistry (Base Sepolia): ${bad(d.registry)}: ${d.threshold} of ${d.attestors.length} attestors (${d.attestors.map((a) => `\`${a}\``).join(", ")}) must sign; a LIST or REFRESH waits ${d.delay_seconds / 60} minutes and settles only with the confirmation of an attestor that did not queue it; any one attestor can veto it.`,
  `- OfficialPoolHook (Base Sepolia): ${bad(d.hook)} (CREATE2 salt \`${d.hook_salt}\`, flags 0x2880).`,
  `- Uniswap v4 PoolManager (Base Sepolia): ${bad("0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408")}.`,
  `- LUMEN: ${bad(d.lumen)}; the impostor with the same name and symbol: ${bad(d.impostor)}.`,
  `- The demo project's site: [${run.site}](https://${run.site}/token.html).`,
  "",
  "The run comes from [`demo-run.json`](demo-run.json).",
  ""
);
for (const s of run.steps) {
  out.push(`## ${s.name}`, "", `${s.at.slice(0, 16).replace("T", " ")} UTC. ${note(s.note)}`, "");
  if (s.genlayer?.length) {
    out.push("GenLayer Studio:", "", "| Who | Call | Status | Result | Transaction |", "|---|---|---|---|---|");
    for (const t of s.genlayer) out.push(`| ${t.who} | \`${cell(cut(t.call, 120))}\` | ${t.status} / ${t.exec} | ${cell(cut(String(t.returned ?? t.refused ?? ""), 220))} | ${gtx(t.hash)} |`);
    out.push("");
  }
  if (s.base?.length) {
    out.push("Base Sepolia:", "", "| Who | Call | Result | Transaction |", "|---|---|---|---|");
    for (const t of s.base) {
      const extra = [t.same === true ? "same sha256 as GenLayer" : t.same === false ? "**different from GenLayer**" : "",
        t.ready_at ? `ready ${t.ready_at.slice(11, 16)} UTC` : "", t.refused ? `refused: ${t.refused}` : ""].filter(Boolean).join("; ");
      out.push(`| ${t.who ?? "relayer"} | ${cell(t.what)} | ${t.ok ? "OK" : `reverted: \`${cell(t.reverted ?? "")}\``}${extra ? `; ${cell(extra)}` : ""} | ${btx(t.tx)} |`);
    }
    out.push("");
  }
}
if (run.stats) out.push("## Totals", "", `PoolGate \`stats()\` after the run: ${Object.entries(run.stats).map(([k, v]) => `${k} ${v}`).join(", ")}.`, "");
writeFileSync(new URL("../docs/REPRODUCTION.md", import.meta.url), out.join("\n"));
console.log("wrote docs/REPRODUCTION.md");
