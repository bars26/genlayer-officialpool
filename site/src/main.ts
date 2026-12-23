import "./style.css";
import { isAddress, type Hex } from "viem";
import { baseOrder, claimOf, gateListing, gateOrders, gateStats, gateTokens, nextSeq, onBase, standing, tokenMeta, unbacked } from "./chain";
import { BASESCAN, DEMO_SITE, HOOK, IMPOSTOR, LUMEN, OFFICIAL_ADDRESS, POOL_GATE, REGISTRY, STUDIO_EXPLORER } from "./config";
import { connect, createPool, readPage, recheck, relay, vouch } from "./wallet";

const $ = (s: string) => document.querySelector(s) as HTMLElement;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const short = (s: string, n = 6) => (s && s.length > 2 * n + 2 ? `${s.slice(0, n + 2)}…${s.slice(-n)}` : s);
const baseAddr = (a: string, n = 4) => `<a href="${BASESCAN}/address/${a}" target="_blank" rel="noopener">${short(a, n)}</a>`;
const glAddr = (a: string) => `<a href="${STUDIO_EXPLORER}/address/${a}" target="_blank" rel="noopener">${short(a, 4)}</a>`;
const glTx = (h: string) => `<a href="${STUDIO_EXPLORER}/tx/${h}" target="_blank" rel="noopener">${short(h)}</a>`;
const baseTx = (h: string) => `<a href="${BASESCAN}/tx/${h}" target="_blank" rel="noopener">${short(h)}</a>`;
const day = (unix: number) => (unix ? new Date(unix * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC" : "-");
/** About 120 characters each side of the address in the passage the site was read with. */
const around = (q: string, token: string) => {
  const i = q.toLowerCase().indexOf(token.toLowerCase());
  if (i < 0) return q.length > 260 ? q.slice(0, 260) + "…" : q;
  const a = Math.max(0, i - 120), b = Math.min(q.length, i + token.length + 120);
  return (a > 0 ? "…" : "") + q.slice(a, b) + (b < q.length ? "…" : "");
};
const pill = (text: string, kind: "ok" | "bad" | "wait") => `<span class="pill ${kind}">${esc(text)}</span>`;

$("#addrs").innerHTML = `PoolGate ${glAddr(POOL_GATE)} · OfficialAddress ${glAddr(OFFICIAL_ADDRESS)} · OfficialRegistry ${baseAddr(REGISTRY)} · OfficialPoolHook ${baseAddr(HOOK)}`;

// ------------------------------------------------------------------ token lookup

async function lookup(token: string) {
  const out = $("#token-out");
  if (!isAddress(token)) {
    out.innerHTML = `<p class="muted">Paste a Base Sepolia token address.</p>`;
    return;
  }
  out.innerHTML = `<p class="muted">Reading GenLayer Studio and Base Sepolia…</p>`;
  const [listing, chain, meta] = await Promise.all([gateListing(token).catch(() => undefined), onBase(token).catch(() => null), tokenMeta(token)]);
  const site = listing?.site || chain?.site || "";
  const claim = site ? await claimOf(site, token).catch(() => null) : null;

  // Never call a token official on Base's word alone: the order behind it must be PoolGate's.
  const forged = chain ? await unbacked(token, chain).catch(() => null) : "";
  const unread = listing === undefined; // GenLayer did not answer, which is not the same as "not listed"
  const behind = !unread && chain?.tradable && listing?.status !== "LISTED";
  const glStatus = listing?.status ? (listing.status === "LISTED" ? pill("LISTED", "ok") : pill(listing.status, "bad")) : pill(unread ? "unreadable" : "never listed", "wait");
  const baseStatus = !chain ? pill("unreadable", "wait")
    : chain.tradable ? pill("tradable", "ok") : chain.status === "NONE" ? pill("not in the registry", "wait") : pill(chain.status === "LISTED" ? "stale: refresh needed" : "DELISTED", "bad");
  const verdict = !chain ? ""
    : forged ? `<p class="verdict bad">Do not trust this listing: Base holds an order GenLayer did not record (${esc(forged)}).</p>`
    : forged === null || unread ? `<p class="verdict bad">Could not compare Base's listing with GenLayer just now; treat it as unchecked.</p>`
    : behind ? `<p class="verdict bad">GenLayer no longer lists this token; Base still lets it trade until the DELIST order reaches it.</p>`
    : chain.canCreate
    ? `<p class="verdict bad">The hook refuses a new ETH/${esc(meta?.symbol ?? "token")} pool: ${esc(chain.canCreate)}.</p>`
    : `<p class="verdict ok">The hook lets anyone create, fill and trade an ETH/${esc(meta?.symbol ?? "token")} pool.</p>`;

  out.innerHTML = `
    ${verdict}
    <div class="grid2">
      <div class="card">
        <h3>On GenLayer · PoolGate</h3>
        <dl>
          <dt>Status</dt><dd>${glStatus}</dd>
          <dt>Token</dt><dd>${esc(meta ? `${meta.name} (${meta.symbol})` : "no ERC-20 at this address")}</dd>
          <dt>Site</dt><dd>${site ? `<a href="https://${esc(site)}" target="_blank" rel="noopener">${esc(site)}</a>` : "-"}</dd>
          <dt>Site's claim</dt><dd>${claim ? `${esc(claim.status)}${claim.page_url ? ` · <a href="${esc(claim.page_url)}" target="_blank" rel="noopener">last page read</a>` : ""}` : "-"}</dd>
          <dt>Passage</dt><dd>${claim?.quote ? `<span class="quote">“${esc(around(claim.quote, token))}”</span>` : "-"}</dd>
          <dt>Confirmed</dt><dd>${listing?.confirmed_at ? esc(listing.confirmed_at.replace("T", " ").slice(0, 16)) + " UTC" : "-"}</dd>
          <dt>Orders</dt><dd>${listing?.n_orders ?? 0}</dd>
        </dl>
      </div>
      <div class="card">
        <h3>On Base · OfficialRegistry</h3>
        <dl>
          <dt>Status</dt><dd>${baseStatus}</dd>
          <dt>Listed until</dt><dd>${chain?.status === "LISTED" && chain.expires ? day(chain.expires) : "-"}</dd>
          <dt>Last order</dt><dd>${chain && chain.status !== "NONE" ? `#${chain.seq}` : "-"}</dd>
          <dt>Address</dt><dd>${baseAddr(token, 6)}</dd>
        </dl>
      </div>
    </div>`;
}

$("#token-form").addEventListener("submit", (e) => {
  e.preventDefault();
  lookup(($("#token-in") as HTMLInputElement).value.trim());
});
document.querySelectorAll<HTMLElement>("[data-lumen]").forEach((e) => (e.dataset.token = LUMEN));
document.querySelectorAll<HTMLElement>("[data-impostor]").forEach((e) => (e.dataset.token = IMPOSTOR));
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-token]")) {
  b.onclick = () => {
    ($("#token-in") as HTMLInputElement).value = b.dataset.token!;
    lookup(b.dataset.token!);
  };
}

// ------------------------------------------------------------------ listed tokens + order book

async function renderTokens() {
  const el = $("#tokens");
  try {
    const [t, s] = await Promise.all([gateTokens(), gateStats()]);
    $("#stats").textContent = `${s.listed} listed · ${s.tokens} tokens seen · ${s.orders} orders`;
    el.innerHTML = (t.listings ?? []).length ? (t.listings as any[]).map((l) => `
      <tr><td>${esc(l.symbol)}</td><td>${baseAddr(l.token)}</td><td>${esc(l.site)}</td>
      <td>${l.status === "LISTED" ? pill("LISTED", "ok") : pill(l.status, "bad")}</td><td>${day(l.expires)}</td></tr>`).join("")
      : `<tr><td colspan="5" class="muted">Nothing listed yet.</td></tr>`;
  } catch {
    el.innerHTML = `<tr><td colspan="5" class="muted">GenLayer Studio is busy; try again in a moment.</td></tr>`;
  }
}

async function renderOrders() {
  const el = $("#orders");
  try {
    const [feed, next] = await Promise.all([gateOrders(0), nextSeq()]);
    const rows = await Promise.all((feed.orders as any[]).map(async (o) => {
      const b = o.seq < next ? await baseOrder(o.seq) : null;
      const st = standing(o.hash, b);
      return `<tr>
        <td>#${o.seq}</td><td>${esc(o.kind)}</td><td>${esc(o.symbol)} ${baseAddr(o.token)}</td><td class="reason">${esc(o.reason)}</td>
        <td class="mono" title="${esc(o.hash)}">${short(o.hash, 5)}</td>
        <td>${pill(st.text, st.kind)}</td></tr>`;
    }));
    el.innerHTML = rows.join("") || `<tr><td colspan="6" class="muted">No orders yet.</td></tr>`;
  } catch {
    el.innerHTML = `<tr><td colspan="6" class="muted">GenLayer Studio is busy; try again in a moment.</td></tr>`;
  }
}

// ------------------------------------------------------------------ MetaMask actions

let owner: Hex | null = null;
const status = (s: string) => ($("#act-status").innerHTML = s);
const busy = (on: boolean) => document.querySelectorAll<HTMLButtonElement>("#act button").forEach((b) => (b.disabled = on));

async function run(fn: () => Promise<string>) {
  busy(true);
  try {
    if (!owner) owner = await connect();
    status(await fn());
  } catch (err: any) {
    status(`<span class="bad-text">${esc(err?.message || err)}</span>`);
  } finally {
    busy(false);
  }
}
const field = (id: string) => ($(id) as HTMLInputElement).value.trim();

$("#btn-check").onclick = () => run(async () => {
  const r = await readPage(owner!, field("#act-site"), field("#act-token"), field("#act-page"), status);
  return `OfficialAddress read the page: <b>${esc(r.out?.status ?? r.out)}</b> · ${glTx(r.hash)}`;
});
$("#btn-vouch").onclick = () => run(async () => {
  const r = await vouch(owner!, field("#act-token"), field("#act-site"), status);
  status("Listed on GenLayer. Asking attestors 1 and 2 to sign it for Base…");
  await relay().catch(() => null);
  renderOrders(); renderTokens();
  return `PoolGate listed it (order #${esc(r.out?.seq)}) · ${glTx(r.hash)}. On Base the LIST waits 30 minutes, then settles only if attestor 3 finds the same order on GenLayer; press “Submit and settle” to make it tradable.`;
});
$("#btn-recheck").onclick = () => run(async () => {
  const r = await recheck(owner!, field("#act-token"), status);
  await relay().catch(() => null);
  renderOrders(); renderTokens();
  return `PoolGate: ${esc(r.out?.kind ?? "updated")} · ${glTx(r.hash)}`;
});
$("#btn-pool").onclick = () => run(async () => {
  const fee = Number(($("#act-fee") as HTMLSelectElement).value);
  const h = await createPool(owner!, field("#act-token"), fee, status);
  return `Pool created on Uniswap v4 through the hook · ${baseTx(h)}`;
});
$("#btn-relay").onclick = async () => {
  status("Asking the attestors…");
  const r = await relay().catch((e) => ({ error: String(e) }));
  status(r.error ? `<span class="bad-text">${esc(r.error)}</span>` : r.skipped ? esc(r.skipped) : (r.done ?? []).length ? (r.done as any[]).map((x) => `order #${x.seq}: ${x.error ? `<span class="bad-text">${esc(x.error)}</span>` : `${esc(x.step)} · ${baseTx(x.tx)}`}`).join("<br>") : "nothing to submit or settle yet");
  renderOrders();
};

// ------------------------------------------------------------------ start

($("#act-token") as HTMLInputElement).value = LUMEN;
($("#act-site") as HTMLInputElement).value = DEMO_SITE;
($("#act-page") as HTMLInputElement).value = `https://${DEMO_SITE}/token.html`;
const q = new URLSearchParams(location.search).get("token");
($("#token-in") as HTMLInputElement).value = q && isAddress(q) ? q : LUMEN;
lookup(($("#token-in") as HTMLInputElement).value);
renderTokens();
renderOrders();
