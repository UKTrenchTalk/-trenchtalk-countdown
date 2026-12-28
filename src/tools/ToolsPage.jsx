// Tools Hub pages: TRENCHSEARCH, TRENCHSCAN, TRENCHTRACK, TRENCHCALC. Lazy-loaded from App.jsx.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "../components/Icon.jsx";
import {
  isSolanaAddress, fmtUsd, fmtNum, fmtPct, shortAddr,
  dexToken, dexSearch, geckoSearch, solPrice, rugcheckReport, rugcheckSummary,
  walletOverview, dexTokensMeta, searchTrenchTalk, webSearch,
} from "./toolsApi.js";
import "./tools.css";

export const TOOLS = [
  { id: "tools-search", key: "search", word: "SEARCH", label: "Search", icon: "search" },
  { id: "tools-scan", key: "scan", word: "SCAN", label: "Scan", icon: "shield" },
  { id: "tools-track", key: "track", word: "TRACK", label: "Track", icon: "trending" },
  { id: "tools-calc", key: "calc", word: "CALC", label: "Calc", icon: "calc" },
];

const EXPLAINERS = {
  "tools-search": "Crypto-only search — tokens, Solana CAs, wallets, TrenchTalk posts, and verified crypto web results.",
  "tools-scan": "Paste any Solana contract address for an instant RugCheck safety breakdown.",
  "tools-track": "Paste any Solana wallet address to inspect SOL balance, tokens, and recent activity.",
  "tools-calc": "Calculate target market-cap multipliers, trade PnL, and live SOL/USD conversions.",
};

const PLACEHOLDERS = {
  "tools-search": "Token, ticker or Solana address",
  "tools-scan": "Paste a Solana contract address",
  "tools-track": "Paste a Solana wallet address",
  "tools-calc": "2.5 sol, $500, a ticker or a CA",
};

const DAPP_DOCK = [
  ["Jupiter", "https://jup.ag"],
  ["Solscan", "https://solscan.io"],
  ["DexScreener", "https://dexscreener.com/solana"],
  ["RugCheck", "https://rugcheck.xyz"],
  ["Pump.fun", "https://pump.fun"],
  ["Raydium", "https://raydium.io/swap"],
  ["DefiLlama", "https://defillama.com"],
  ["CoinGecko", "https://www.coingecko.com"],
];

function openCoin(coin) {
  if (!coin?.mint) return;
  const detail = coin.source === "coingecko"
    ? { source: "coingecko", coinId: coin.id, symbol: coin.symbol, name: coin.name, mint: coin.id }
    : { mint: coin.mint, chainId: coin.chainId || "solana", symbol: coin.symbol || "", name: coin.name || "" };
  window.dispatchEvent(new CustomEvent("tt:open-coin", { detail }));
}

function Ext({ href, children, className = "" }) {
  return <a className={className} href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function CoinLogo({ src, symbol }) {
  const [bad, setBad] = useState(false);
  if (!src || bad) return <span className="tl-coin-logo is-fallback" aria-hidden="true">{String(symbol || "?").slice(0, 1).toUpperCase()}</span>;
  return <img className="tl-coin-logo" src={src} alt="" loading="lazy" onError={() => setBad(true)} />;
}

/* ---------- Shared hero: giant two-tone wordmark, pill input, one explainer line ---------- */
function Hero({ tool, value, onChange, onSubmit, busy, compact, children }) {
  const meta = TOOLS.find((t) => t.id === tool) || TOOLS[0];
  return (
    <div className={`tl-hero ${compact ? "is-compact" : ""}`}>
      <h1 className="tl-wordmark" aria-label={`Trench${meta.word.toLowerCase()}`}>
        <span>TRENCH</span><span className="tl-wordmark-accent">{meta.word}</span>
      </h1>
      <form className="tl-search" role="search" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        <span className="tl-search-icon" aria-hidden="true"><Icon name={meta.icon} size={20} /></span>
        <input
          className="tl-search-input"
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={PLACEHOLDERS[tool]}
          aria-label={PLACEHOLDERS[tool]}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck="false"
          enterKeyHint={tool === "tools-calc" ? "done" : "search"}
        />
        {value && (
          <button type="button" className="tl-search-clear" aria-label="Clear" onClick={() => onChange("")}>
            <Icon name="close" size={16} stroke={2.2} />
          </button>
        )}
        <button type="submit" className="tl-search-go" disabled={busy}>
          {busy ? <span className="tl-spinner" aria-hidden="true" /> : tool === "tools-calc" ? "Go" : tool === "tools-search" ? "Search" : tool === "tools-scan" ? "Scan" : "Track"}
        </button>
      </form>
      <p className="tl-explainer">{EXPLAINERS[tool]}</p>
      {children}
    </div>
  );
}

function ToolSwitch({ tool, onNavigate }) {
  return (
    <nav className="tl-switch" aria-label="Tools">
      {TOOLS.map((t) => (
        <button key={t.id} type="button" className={t.id === tool ? "is-on" : ""} aria-current={t.id === tool ? "page" : undefined} onClick={() => t.id !== tool && onNavigate(t.id)}>
          TRENCH<span>{t.word}</span>
        </button>
      ))}
    </nav>
  );
}

/* ---------- TRENCHSEARCH ---------- */
function CoinRow({ coin, onScan }) {
  const up = (coin.change24h ?? 0) >= 0;
  return (
    <div className="tl-coin-row">
      <button type="button" className="tl-coin-main" onClick={() => openCoin(coin)}>
        <CoinLogo src={coin.logo} symbol={coin.symbol} />
        <span className="tl-coin-id">
          <strong>{coin.name || coin.symbol}</strong>
          <small>{coin.symbol}{coin.mint ? ` · ${shortAddr(coin.mint)}` : ""}{coin.chainId && coin.chainId !== "solana" ? ` · ${coin.chainId}` : ""}</small>
        </span>
        <span className="tl-coin-nums">
          <strong>{fmtUsd(coin.priceUsd)}</strong>
          <small className={up ? "is-up" : "is-down"}>{fmtPct(coin.change24h)} · MC {fmtUsd(coin.marketCap)}</small>
        </span>
      </button>
      <span className="tl-coin-actions">
        {onScan && coin.chainId === "solana" && <button type="button" onClick={() => onScan(coin.mint)}>Scan</button>}
        {coin.dexUrl && <Ext href={coin.dexUrl}>DexScreener</Ext>}
        {coin.mint && coin.chainId === "solana" && <Ext href={`https://solscan.io/token/${coin.mint}`}>Solscan</Ext>}
      </span>
    </div>
  );
}

function SearchTool({ query, setQuery, runKey, onNavigate, onOpenPost, onOpenProfile, onOpenCommunity, setBusy }) {
  const [state, setState] = useState({ status: "idle" });
  const abortRef = useRef(null);

  useEffect(() => {
    const q = query.trim();
    if (!runKey || !q) { setState({ status: "idle" }); return undefined; }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const opts = { signal: ctrl.signal };
    setBusy(true);
    setState({ status: "loading", q });
    const isAddr = isSolanaAddress(q);

    (async () => {
      const next = { status: "done", q, kind: isAddr ? "address" : "text", coins: [], gecko: [], tt: null, web: [], token: null, risk: null, walletLike: false };
      const jobs = [];
      if (isAddr) {
        jobs.push(dexToken(q, opts).then((c) => { next.token = c; }).catch(() => {}));
        jobs.push(rugcheckSummary(q, opts).then((r) => { next.risk = r; }));
      } else {
        jobs.push(dexSearch(q, opts).then((c) => { next.coins = c; }).catch(() => {}));
        jobs.push(geckoSearch(q, opts).then((c) => { next.gecko = c; }).catch(() => {}));
      }
      if (!isAddr) jobs.push(searchTrenchTalk(q).then((r) => { next.tt = r; }).catch(() => {}));
      jobs.push(webSearch(isAddr ? q : q.replace(/^\$/, ""), opts).then((r) => { next.web = r; }).catch(() => {}));
      await Promise.allSettled(jobs);
      if (ctrl.signal.aborted) return;
      // A base58 address with no token market is most likely a wallet.
      if (isAddr && !next.token) next.walletLike = true;
      setState(next);
      setBusy(false);
    })();
    return () => ctrl.abort();
  }, [runKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const scan = (mint) => onNavigate("tools-scan", mint);
  const track = (addr) => onNavigate("tools-track", addr);

  if (state.status === "idle") {
    return (
      <div className="tl-dock" aria-label="Trusted crypto apps">
        {DAPP_DOCK.map(([label, href]) => <Ext key={label} href={href} className="tl-dock-chip">{label}</Ext>)}
      </div>
    );
  }
  if (state.status === "loading") return <div className="tl-loading" aria-live="polite"><span className="tl-spinner" /> Searching the trenches…</div>;

  const tt = state.tt || { posts: [], people: [], communities: [] };
  const ttCount = tt.posts.length + tt.people.length + tt.communities.length;
  const geckoOnly = state.gecko.filter((g) => !state.coins.some((c) => String(c.symbol).toUpperCase() === g.symbol));
  const nothing = !state.token && !state.coins.length && !geckoOnly.length && !ttCount && !state.web.length && !state.walletLike;

  return (
    <div className="tl-results">
      {state.kind === "address" && state.token && (
        <section className="tl-card tl-token-hero">
          <div className="tl-token-head">
            <CoinLogo src={state.token.logo} symbol={state.token.symbol} />
            <div className="tl-coin-id">
              <strong>{state.token.name}</strong>
              <small>{state.token.symbol} · {shortAddr(state.q)}</small>
            </div>
            {state.risk && <RiskBadge summary={state.risk} />}
          </div>
          <dl className="tl-stats">
            <div><dt>Price</dt><dd>{fmtUsd(state.token.priceUsd)}</dd></div>
            <div><dt>24h</dt><dd className={(state.token.change24h ?? 0) >= 0 ? "is-up" : "is-down"}>{fmtPct(state.token.change24h)}</dd></div>
            <div><dt>Market cap</dt><dd>{fmtUsd(state.token.marketCap)}</dd></div>
            <div><dt>Liquidity</dt><dd>{fmtUsd(state.token.liquidity)}</dd></div>
          </dl>
          <div className="tl-actions">
            <button type="button" className="tl-btn is-primary" onClick={() => openCoin(state.token)}>Open coin page</button>
            {state.token.chainId === "solana" && <button type="button" className="tl-btn" onClick={() => scan(state.q)}>Run TRENCHSCAN</button>}
            <Ext className="tl-btn" href={`https://solscan.io/token/${state.q}`}>Solscan</Ext>
          </div>
        </section>
      )}

      {state.walletLike && (
        <section className="tl-card">
          <h2 className="tl-card-title">Solana address</h2>
          <p className="tl-muted">No trading pair found for <code>{shortAddr(state.q)}</code>. It may be a wallet, or a token that isn't trading yet.</p>
          <div className="tl-actions">
            <button type="button" className="tl-btn is-primary" onClick={() => track(state.q)}>Track as wallet</button>
            <button type="button" className="tl-btn" onClick={() => scan(state.q)}>Scan as token</button>
            <Ext className="tl-btn" href={`https://solscan.io/account/${state.q}`}>Solscan</Ext>
          </div>
        </section>
      )}

      {(state.coins.length > 0 || geckoOnly.length > 0) && (
        <section className="tl-card">
          <h2 className="tl-card-title">Tokens</h2>
          <div className="tl-coin-list">
            {state.coins.map((c) => <CoinRow key={c.mint} coin={c} onScan={scan} />)}
            {geckoOnly.map((g) => (
              <div className="tl-coin-row" key={g.id}>
                <button type="button" className="tl-coin-main" onClick={() => openCoin({ ...g, source: "coingecko" })}>
                  <CoinLogo src={g.logo} symbol={g.symbol} />
                  <span className="tl-coin-id"><strong>{g.name}</strong><small>{g.symbol} · CoinGecko</small></span>
                  <span className="tl-coin-nums"><small>{g.rank ? `Rank #${g.rank}` : ""}</small></span>
                </button>
                <span className="tl-coin-actions"><Ext href={`https://www.coingecko.com/en/coins/${g.id}`}>CoinGecko</Ext></span>
              </div>
            ))}
          </div>
        </section>
      )}

      {ttCount > 0 && (
        <section className="tl-card">
          <h2 className="tl-card-title">On TrenchTalk</h2>
          {tt.people.length > 0 && (
            <div className="tl-chips">
              {tt.people.map((p) => (
                <button type="button" key={p.uid} className="tl-chip" onClick={() => onOpenProfile?.(p.uid)}>
                  {p.avatarUrl ? <img src={p.avatarUrl} alt="" /> : <span className="tl-chip-fallback">{(p.displayName || p.username || "?")[0].toUpperCase()}</span>}
                  <span>{p.displayName || p.username}</span><small>@{p.username}</small>
                </button>
              ))}
            </div>
          )}
          {tt.communities.length > 0 && (
            <div className="tl-chips">
              {tt.communities.map((c) => (
                <button type="button" key={c.id} className="tl-chip" onClick={() => onOpenCommunity?.(c.id)}>
                  <span className="tl-chip-fallback">◈</span><span>{c.name || c.id}</span><small>Community</small>
                </button>
              ))}
            </div>
          )}
          {tt.posts.length > 0 && (
            <ul className="tl-post-list">
              {tt.posts.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => onOpenPost?.(p.id)}>
                    <strong>{p.authorName || "Member"}</strong>{p.authorUsername && <small> @{p.authorUsername}</small>}
                    <span>{String(p.text || "").slice(0, 220)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {state.web.length > 0 && (
        <section className="tl-card">
          <h2 className="tl-card-title">Crypto web results <small>verified crypto sites only</small></h2>
          <ul className="tl-web-list">
            {state.web.map((r) => (
              <li key={r.url}>
                <Ext href={r.url}>
                  <small>{r.domain}{r.source ? ` · ${r.source}` : ""}</small>
                  <strong>{r.title}</strong>
                  {r.snippet && <span>{r.snippet}</span>}
                </Ext>
              </li>
            ))}
          </ul>
        </section>
      )}

      {nothing && <div className="tl-card tl-empty">No crypto results for “{state.q}”. Try a ticker like <b>$BONK</b>, a Solana contract address, or a wallet.</div>}
    </div>
  );
}

function RiskBadge({ summary }) {
  const risks = Array.isArray(summary?.risks) ? summary.risks : [];
  const levels = risks.map((r) => String(r.level || "").toLowerCase());
  const tone = levels.includes("danger") || levels.includes("critical") ? "danger" : levels.includes("warn") ? "warn" : "good";
  const label = tone === "danger" ? "Danger" : tone === "warn" ? "Warn" : "Good";
  const score = summary?.score_normalised;
  return <span className={`tl-risk is-${tone}`}>{label}{score != null ? ` · ${Math.round(score)}` : ""}</span>;
}

/* ---------- TRENCHSCAN ---------- */
function ScanTool({ query, runKey, setBusy, onNavigate }) {
  const [state, setState] = useState({ status: "idle" });
  useEffect(() => {
    const q = query.trim();
    if (!runKey) return undefined;
    if (!isSolanaAddress(q)) { setState({ status: "invalid" }); return undefined; }
    const ctrl = new AbortController();
    const opts = { signal: ctrl.signal };
    setBusy(true);
    setState({ status: "loading" });
    Promise.allSettled([rugcheckReport(q, opts), dexToken(q, opts)]).then(([rc, dx]) => {
      if (ctrl.signal.aborted) return;
      setBusy(false);
      if (rc.status !== "fulfilled" || !rc.value) { setState({ status: "error", q }); return; }
      setState({ status: "done", q, report: rc.value, coin: dx.status === "fulfilled" ? dx.value : null });
    });
    return () => ctrl.abort();
  }, [runKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (state.status === "idle") return null;
  if (state.status === "invalid") return <div className="tl-card tl-empty">That doesn't look like a Solana contract address. Paste the token's mint address (32–44 characters).</div>;
  if (state.status === "loading") return <div className="tl-loading"><span className="tl-spinner" /> Running safety checks…</div>;
  if (state.status === "error") return <div className="tl-card tl-empty">RugCheck couldn't return a report for <code>{shortAddr(state.q)}</code>. Check the address and try again.</div>;

  const r = state.report;
  const coin = state.coin;
  const risks = Array.isArray(r.risks) ? r.risks : [];
  const levels = risks.map((x) => String(x.level || "").toLowerCase());
  const tone = r.rugged || levels.includes("danger") || levels.includes("critical") ? "danger" : levels.includes("warn") ? "warn" : "good";
  const label = r.rugged ? "Rugged" : tone === "danger" ? "Danger" : tone === "warn" ? "Warn" : "Good";
  const name = r.tokenMeta?.name || r.fileMeta?.name || coin?.name || "Unknown token";
  const symbol = r.tokenMeta?.symbol || r.fileMeta?.symbol || coin?.symbol || "";
  const logo = r.fileMeta?.image || coin?.logo || "";
  const known = r.knownAccounts || {};
  const holders = Array.isArray(r.topHolders) ? r.topHolders : [];
  const isLp = (h) => {
    const k = known[h.owner] || known[h.address];
    const t = String(k?.type || "").toUpperCase();
    return t === "AMM" || t === "LOCKER";
  };
  const nonLp = holders.filter((h) => !isLp(h));
  const top10 = (nonLp.length ? nonLp : holders).slice(0, 10).reduce((s, h) => s + (Number(h.pct) || 0), 0);
  const insiders = r.graphInsidersDetected ?? (Array.isArray(r.insiderNetworks) ? r.insiderNetworks.length : 0);
  const lp = (r.markets || []).reduce((m, x) => Math.max(m, Number(x?.lp?.lpLockedPct) || 0), 0);
  const hasLp = (r.markets || []).some((x) => x?.lp && x.lp.lpLockedPct != null);
  const mintRevoked = !r.mintAuthority;
  const freezeRevoked = !r.freezeAuthority;
  const checks = [
    ["Mint authority", mintRevoked ? "Revoked" : "Active", mintRevoked ? "good" : "danger"],
    ["Freeze authority", freezeRevoked ? "Revoked" : "Active", freezeRevoked ? "good" : "danger"],
    ["Top 10 holders", holders.length ? `${top10.toFixed(1)}%` : "—", !holders.length ? "" : top10 <= 25 ? "good" : top10 <= 45 ? "warn" : "danger"],
    ["Insider networks", insiders > 0 ? String(insiders) : "None", insiders >= 3 ? "danger" : insiders > 0 ? "warn" : "good"],
    ["LP locked / burned", hasLp ? `${Math.min(100, lp).toFixed(lp >= 10 ? 0 : 1)}%` : "—", !hasLp ? "" : lp >= 80 ? "good" : lp >= 30 ? "warn" : "danger"],
    ["Holders", r.totalHolders != null ? Number(r.totalHolders).toLocaleString() : "—", ""],
  ];

  return (
    <div className="tl-results">
      <section className="tl-card">
        <div className="tl-token-head">
          <CoinLogo src={logo} symbol={symbol} />
          <div className="tl-coin-id">
            <strong>{name}</strong>
            <small>{symbol}{symbol ? " · " : ""}{shortAddr(state.q)}</small>
          </div>
          <span className={`tl-risk is-${tone}`}>{label}{r.score_normalised != null ? ` · ${Math.round(r.score_normalised)}` : ""}</span>
        </div>
        <dl className="tl-stats">
          <div><dt>Price</dt><dd>{fmtUsd(coin?.priceUsd ?? r.price)}</dd></div>
          <div><dt>Market cap</dt><dd>{fmtUsd(coin?.marketCap)}</dd></div>
          <div><dt>Liquidity</dt><dd>{fmtUsd(coin?.liquidity ?? r.totalMarketLiquidity)}</dd></div>
          <div><dt>24h volume</dt><dd>{fmtUsd(coin?.volume24h)}</dd></div>
        </dl>
        <div className="tl-checks">
          {checks.map(([k, v, t]) => (
            <div key={k} className={`tl-check ${t ? `is-${t}` : ""}`}><span>{k}</span><strong>{v}</strong></div>
          ))}
        </div>
        <div className="tl-actions">
          <button type="button" className="tl-btn is-primary" onClick={() => openCoin(coin || { mint: state.q, chainId: "solana", symbol, name })}>Open coin page</button>
          <Ext className="tl-btn" href={`https://solscan.io/token/${state.q}`}>Solscan</Ext>
          <Ext className="tl-btn" href={coin?.dexUrl || `https://dexscreener.com/solana/${state.q}`}>DexScreener</Ext>
          <Ext className="tl-btn" href={`https://rugcheck.xyz/tokens/${state.q}`}>RugCheck</Ext>
          <Ext className="tl-btn" href={`https://app.bubblemaps.io/sol/token/${state.q}`}>Bubblemaps</Ext>
        </div>
      </section>

      <section className="tl-card">
        <h2 className="tl-card-title">Risk flags</h2>
        {risks.length === 0 ? (
          <p className="tl-muted">No risk flags reported by RugCheck.</p>
        ) : (
          <ul className="tl-flags">
            {risks.map((x, i) => {
              const lv = String(x.level || "warn").toLowerCase();
              const t = lv === "danger" || lv === "critical" ? "danger" : lv === "warn" ? "warn" : "good";
              return (
                <li key={i}>
                  <span className={`tl-pill is-${t}`}>{t === "danger" ? "Danger" : t === "warn" ? "Warn" : "Info"}</span>
                  <div><strong>{x.name}</strong>{x.value ? <small> {x.value}</small> : null}{x.description && <p>{x.description}</p>}</div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="tl-fineprint">Automated data from RugCheck and DexScreener. Not financial advice.</p>
      </section>
    </div>
  );
}

/* ---------- TRENCHTRACK ---------- */
const WATCH_KEY = "tt-tools-wallet-watchlist";
function readWatch() {
  try { const v = JSON.parse(localStorage.getItem(WATCH_KEY) || "[]"); return Array.isArray(v) ? v.filter((w) => w && isSolanaAddress(w.address)) : []; } catch { return []; }
}
function writeWatch(list) { try { localStorage.setItem(WATCH_KEY, JSON.stringify(list.slice(0, 30))); } catch { /* ignore */ } }

function timeAgoShort(ms) {
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(ms).toLocaleDateString([], { day: "numeric", month: "short" });
}

function TrackTool({ query, setQuery, runKey, setBusy }) {
  const [state, setState] = useState({ status: "idle" });
  const [watch, setWatch] = useState(readWatch);
  const [labelDraft, setLabelDraft] = useState("");
  const [labelling, setLabelling] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (!runKey) return undefined;
    if (!isSolanaAddress(q)) { setState({ status: "invalid" }); return undefined; }
    const ctrl = new AbortController();
    const opts = { signal: ctrl.signal };
    setBusy(true);
    setLabelling(false);
    setState({ status: "loading" });
    Promise.all([walletOverview(q, opts), solPrice(opts).catch(() => null)]).then(async ([w, sol]) => {
      if (ctrl.signal.aborted) return;
      const meta = await dexTokensMeta(w.tokens.map((t) => t.mint), opts);
      if (ctrl.signal.aborted) return;
      setBusy(false);
      setState({ status: "done", q, ...w, solPrice: sol, meta });
    }).catch(() => {
      if (ctrl.signal.aborted) return;
      setBusy(false);
      setState({ status: "error", q });
    });
    return () => ctrl.abort();
  }, [runKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveWatch = (list) => { setWatch(list); writeWatch(list); };
  const current = state.status === "done" ? state.q : "";
  const pinned = current && watch.some((w) => w.address === current);

  const chips = watch.length > 0 && (
    <div className="tl-dock tl-watch" aria-label="Saved wallets">
      {watch.map((w) => (
        <span key={w.address} className={`tl-dock-chip tl-watch-chip ${w.address === current ? "is-on" : ""}`}>
          <button type="button" onClick={() => setQuery(w.address, true)} title={w.address}>{w.label || shortAddr(w.address)}</button>
          <button type="button" className="tl-watch-x" aria-label={`Remove ${w.label || shortAddr(w.address)}`} onClick={() => saveWatch(watch.filter((x) => x.address !== w.address))}><Icon name="close" size={12} stroke={2.4} /></button>
        </span>
      ))}
    </div>
  );

  let body = null;
  if (state.status === "invalid") body = <div className="tl-card tl-empty">That doesn't look like a Solana wallet address (32–44 characters).</div>;
  else if (state.status === "loading") body = <div className="tl-loading"><span className="tl-spinner" /> Loading wallet…</div>;
  else if (state.status === "error") body = <div className="tl-card tl-empty">Couldn't load <code>{shortAddr(state.q)}</code> from Solana RPC. Try again in a moment.</div>;
  else if (state.status === "done") {
    const tokens = state.tokens.map((t) => ({ ...t, ...(state.meta.get(t.mint) || {}) }));
    const tokenUsd = tokens.reduce((s, t) => s + (t.priceUsd ? t.priceUsd * t.amount : 0), 0);
    body = (
      <div className="tl-results">
        <section className="tl-card">
          <div className="tl-token-head">
            <span className="tl-coin-logo is-fallback" aria-hidden="true"><Icon name="wallet" size={20} /></span>
            <div className="tl-coin-id"><strong>{shortAddr(state.q)}</strong><small><Ext href={`https://solscan.io/account/${state.q}`}>View on Solscan</Ext></small></div>
            {pinned ? (
              <button type="button" className="tl-btn" onClick={() => saveWatch(watch.filter((w) => w.address !== current))}>Unpin</button>
            ) : (
              <button type="button" className="tl-btn is-primary" onClick={() => { setLabelling(true); setLabelDraft(""); }}><Icon name="pin" size={14} /> Pin wallet</button>
            )}
          </div>
          {labelling && !pinned && (
            <form className="tl-inline-form" onSubmit={(e) => { e.preventDefault(); saveWatch([{ address: current, label: labelDraft.trim().slice(0, 28) }, ...watch]); setLabelling(false); }}>
              <input value={labelDraft} onChange={(e) => setLabelDraft(e.target.value)} placeholder="Label, e.g. Whale #1 or Dev wallet" maxLength={28} aria-label="Wallet label" autoFocus />
              <button type="submit" className="tl-btn is-primary">Save</button>
            </form>
          )}
          <dl className="tl-stats">
            <div><dt>SOL balance</dt><dd>{fmtNum(state.sol, 4)} SOL</dd></div>
            <div><dt>SOL value</dt><dd>{state.solPrice ? fmtUsd(state.sol * state.solPrice) : "—"}</dd></div>
            <div><dt>Tokens held</dt><dd>{state.tokens.length}</dd></div>
            <div><dt>Tokens value*</dt><dd>{tokenUsd ? fmtUsd(tokenUsd) : "—"}</dd></div>
          </dl>
        </section>
        <section className="tl-card">
          <h2 className="tl-card-title">Token holdings</h2>
          {tokens.length === 0 ? <p className="tl-muted">No SPL tokens in this wallet.</p> : (
            <ul className="tl-holdings">
              {tokens.slice(0, 40).map((t) => (
                <li key={t.mint}>
                  <button type="button" onClick={() => openCoin({ mint: t.mint, chainId: "solana", symbol: t.symbol, name: t.name })}>
                    <CoinLogo src={t.logo} symbol={t.symbol || t.mint} />
                    <span className="tl-coin-id"><strong>{t.symbol || shortAddr(t.mint)}</strong><small>{t.name || shortAddr(t.mint)}</small></span>
                    <span className="tl-coin-nums"><strong>{fmtNum(t.amount, 4)}</strong><small>{t.priceUsd ? fmtUsd(t.priceUsd * t.amount) : ""}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="tl-fineprint">*Only tokens with a DexScreener market are valued.</p>
        </section>
        <section className="tl-card">
          <h2 className="tl-card-title">Recent activity</h2>
          {state.activity.length === 0 ? <p className="tl-muted">No recent transactions found.</p> : (
            <ul className="tl-activity">
              {state.activity.map((a) => (
                <li key={a.signature}>
                  <Ext href={`https://solscan.io/tx/${a.signature}`}><code>{shortAddr(a.signature)}</code></Ext>
                  <span>{timeAgoShort(a.time)}</span>
                  {a.failed && <span className="tl-pill is-danger">Failed</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }
  return <>{chips}{body}</>;
}

/* ---------- TRENCHCALC ---------- */
const parseN = (v) => {
  const s = String(v ?? "").replace(/[$,\s]/g, "").toLowerCase();
  if (!s) return null;
  const m = s.match(/^(-?\d*\.?\d+)([kmb])?$/);
  if (!m) return null;
  const mult = m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : m[2] === "b" ? 1e9 : 1;
  return Number(m[1]) * mult;
};
const fmtX = (n) => (n == null || !Number.isFinite(n) ? "—" : `${n >= 100 ? n.toFixed(0) : n.toFixed(2)}x`);

function Field({ label, value, onChange, placeholder, suffix }) {
  return (
    <label className="tl-field">
      <span>{label}</span>
      <span className="tl-field-box">
        <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete="off" />
        {suffix && <em>{suffix}</em>}
      </span>
    </label>
  );
}

function CalcTool({ query, runKey, setBusy }) {
  const [mode, setMode] = useState("mcap");
  const [sol, setSol] = useState(null);
  const [note, setNote] = useState("");
  // Target mcap
  const [entry, setEntry] = useState("");
  const [target, setTarget] = useState("");
  const [invest, setInvest] = useState("");
  const [investUnit, setInvestUnit] = useState("usd");
  // PnL
  const [buy, setBuy] = useState("");
  const [sell, setSell] = useState("");
  const [amount, setAmount] = useState("");
  const [fees, setFees] = useState("0");
  // Converter
  const [solAmt, setSolAmt] = useState("1");
  const [usdAmt, setUsdAmt] = useState("");
  const [coinInfo, setCoinInfo] = useState(null);

  useEffect(() => {
    let live = true;
    solPrice().then((p) => { if (live && p) { setSol(p); setUsdAmt((u) => u || p.toFixed(2)); } }).catch(() => {});
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!runKey || !q) return undefined;
    const m = q.match(/^\$?\s*([\d.,]+)\s*([a-z$]*)$/i);
    if (m) {
      const n = parseN(m[1]);
      const unit = m[2].toLowerCase();
      if (n != null) {
        if (unit === "sol") { setMode("convert"); setSolAmt(String(n)); if (sol) setUsdAmt((n * sol).toFixed(2)); setNote(`${n} SOL loaded into the converter.`); }
        else { setMode("mcap"); setInvest(String(n)); setInvestUnit("usd"); setNote(`${fmtUsd(n)} loaded as your investment.`); }
        return undefined;
      }
    }
    const ctrl = new AbortController();
    setBusy(true);
    const p = isSolanaAddress(q) ? dexToken(q, { signal: ctrl.signal }) : dexSearch(q, { signal: ctrl.signal }).then((l) => l[0] || null);
    p.then((coin) => {
      if (ctrl.signal.aborted) return;
      setBusy(false);
      if (!coin) { setNote(`Couldn't find a token for “${q}”.`); return; }
      setCoinInfo(coin);
      setMode("mcap");
      if (coin.marketCap) setEntry(String(Math.round(coin.marketCap)));
      if (coin.priceUsd) setBuy(String(coin.priceUsd));
      setNote(`${coin.symbol || coin.name}: market cap ${fmtUsd(coin.marketCap)} loaded as entry, price ${fmtUsd(coin.priceUsd)} as buy price.`);
    }).catch(() => { if (!ctrl.signal.aborted) { setBusy(false); setNote("Lookup failed. Try again."); } });
    return () => ctrl.abort();
  }, [runKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const e = parseN(entry), t = parseN(target), inv = parseN(invest);
  const mult = e && t ? t / e : null;
  const invUsd = inv == null ? null : investUnit === "sol" && sol ? inv * sol : inv;
  const finalVal = mult != null && invUsd != null ? mult * invUsd : null;

  const b = parseN(buy), s = parseN(sell), amt = parseN(amount), fee = parseN(fees) || 0;
  const pnl = b && s != null && amt != null ? (() => {
    const cost = b * amt;
    const gross = s * amt;
    const feeCost = (cost + gross) * (fee / 100);
    const net = gross - cost - feeCost;
    return { cost, net, roi: cost ? (net / cost) * 100 : null };
  })() : null;

  return (
    <div className="tl-results tl-calc">
      <div className="tl-modes" role="tablist" aria-label="Calculator">
        {[["mcap", "Target Mcap"], ["pnl", "Trade PnL"], ["convert", "SOL ↔ USD"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? "is-on" : ""} onClick={() => setMode(id)}>{label}</button>
        ))}
      </div>
      {note && <p className="tl-note">{coinInfo && <CoinLogo src={coinInfo.logo} symbol={coinInfo.symbol} />}{note}</p>}

      {mode === "mcap" && (
        <section className="tl-card">
          <div className="tl-fields">
            <Field label="Entry market cap" value={entry} onChange={setEntry} placeholder="e.g. 50k" suffix="$" />
            <Field label="Target market cap" value={target} onChange={setTarget} placeholder="e.g. 1m" suffix="$" />
            <Field label="Investment" value={invest} onChange={setInvest} placeholder="e.g. 100" suffix={investUnit === "sol" ? "SOL" : "$"} />
          </div>
          <div className="tl-unit" role="group" aria-label="Investment currency">
            <button type="button" className={investUnit === "usd" ? "is-on" : ""} onClick={() => setInvestUnit("usd")}>USD</button>
            <button type="button" className={investUnit === "sol" ? "is-on" : ""} onClick={() => setInvestUnit("sol")}>SOL</button>
          </div>
          <dl className="tl-stats tl-stats-out">
            <div><dt>Multiplier</dt><dd className="tl-big">{fmtX(mult)}</dd></div>
            <div><dt>Final value</dt><dd>{finalVal != null ? fmtUsd(finalVal, { compact: false }) : "—"}{finalVal != null && sol ? <small> · {fmtNum(finalVal / sol, 3)} SOL</small> : null}</dd></div>
            <div><dt>Profit</dt><dd className={finalVal != null && invUsd != null ? (finalVal - invUsd >= 0 ? "is-up" : "is-down") : ""}>{finalVal != null && invUsd != null ? fmtUsd(finalVal - invUsd, { compact: false }) : "—"}</dd></div>
          </dl>
        </section>
      )}

      {mode === "pnl" && (
        <section className="tl-card">
          <div className="tl-fields">
            <Field label="Buy price" value={buy} onChange={setBuy} placeholder="0.00" suffix="$" />
            <Field label="Sell price" value={sell} onChange={setSell} placeholder="0.00" suffix="$" />
            <Field label="Amount (tokens)" value={amount} onChange={setAmount} placeholder="e.g. 1000000" />
            <Field label="Fees (each side)" value={fees} onChange={setFees} placeholder="0" suffix="%" />
          </div>
          <dl className="tl-stats tl-stats-out">
            <div><dt>Cost</dt><dd>{pnl ? fmtUsd(pnl.cost, { compact: false }) : "—"}</dd></div>
            <div><dt>Net PnL</dt><dd className={`tl-big ${pnl ? (pnl.net >= 0 ? "is-up" : "is-down") : ""}`}>{pnl ? fmtUsd(pnl.net, { compact: false }) : "—"}</dd></div>
            <div><dt>ROI</dt><dd className={pnl?.roi != null ? (pnl.roi >= 0 ? "is-up" : "is-down") : ""}>{pnl?.roi != null ? fmtPct(pnl.roi) : "—"}</dd></div>
          </dl>
        </section>
      )}

      {mode === "convert" && (
        <section className="tl-card">
          <p className="tl-muted tl-sol-price">{sol ? <>1 SOL = <b>{fmtUsd(sol, { compact: false })}</b> · live</> : "Loading live SOL price…"}</p>
          <div className="tl-fields tl-fields-2">
            <Field label="SOL" value={solAmt} onChange={(v) => { setSolAmt(v); const n = parseN(v); setUsdAmt(n != null && sol ? (n * sol).toFixed(2) : ""); }} placeholder="0" suffix="SOL" />
            <Field label="USD" value={usdAmt} onChange={(v) => { setUsdAmt(v); const n = parseN(v); setSolAmt(n != null && sol ? String(+(n / sol).toFixed(6)) : ""); }} placeholder="0" suffix="$" />
          </div>
        </section>
      )}
      <p className="tl-fineprint">Estimates only. Not financial advice.</p>
    </div>
  );
}

/* ---------- Page shell ---------- */
export default function ToolsPage({ tool = "tools-search", onNavigate, onOpenPost, onOpenProfile, onOpenCommunity }) {
  const initial = useMemo(() => {
    try { return sessionStorage.getItem("tt-tools-prefill") || ""; } catch { return ""; }
  }, []);
  const [inputs, setInputs] = useState(() => ({ [tool]: initial }));
  const [runs, setRuns] = useState(() => ({ [tool]: initial ? 1 : 0 }));
  const [busy, setBusy] = useState(false);
  useEffect(() => { try { sessionStorage.removeItem("tt-tools-prefill"); } catch { /* ignore */ } }, []);

  const value = inputs[tool] || "";
  const setValue = (v) => setInputs((s) => ({ ...s, [tool]: v }));
  const submit = useCallback(() => {
    setRuns((s) => ({ ...s, [tool]: (s[tool] || 0) + 1 }));
  }, [tool]);
  const runKey = runs[tool] || 0;

  // Switching tools with a prefilled address (e.g. Search → Scan).
  const go = (next, prefill) => {
    if (prefill) {
      setInputs((s) => ({ ...s, [next]: prefill }));
      setRuns((s) => ({ ...s, [next]: (s[next] || 0) + 1 }));
    }
    onNavigate(next);
  };
  const trackSetQuery = (addr, run) => {
    setInputs((s) => ({ ...s, "tools-track": addr }));
    if (run) setRuns((s) => ({ ...s, "tools-track": (s["tools-track"] || 0) + 1 }));
  };

  const hasResults = runKey > 0 && (tool !== "tools-calc" || Boolean(value.trim()));
  const compact = hasResults;

  return (
    <section className={`tl-page tl-${tool} ${compact ? "has-run" : ""}`} aria-label="Tools">
      <ToolSwitch tool={tool} onNavigate={(id) => go(id)} />
      <Hero tool={tool} value={value} onChange={(v) => { setValue(v); if (!v && tool !== "tools-calc") setRuns((s) => ({ ...s, [tool]: 0 })); }} onSubmit={submit} busy={busy} compact={compact}>
        {tool === "tools-search" && <SearchTool query={value} setQuery={setValue} runKey={runKey} onNavigate={go} onOpenPost={onOpenPost} onOpenProfile={onOpenProfile} onOpenCommunity={onOpenCommunity} setBusy={setBusy} />}
        {tool === "tools-track" && runKey === 0 && null}
      </Hero>
      <div className="tl-body">
        {tool === "tools-scan" && <ScanTool query={value} runKey={runKey} setBusy={setBusy} onNavigate={go} />}
        {tool === "tools-track" && <TrackTool query={value} setQuery={trackSetQuery} runKey={runKey} setBusy={setBusy} />}
        {tool === "tools-calc" && <CalcTool query={value} runKey={runKey} setBusy={setBusy} />}
      </div>
    </section>
  );
}
