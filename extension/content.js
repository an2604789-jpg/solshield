(() => {
  const ROOT_ID = 'solshield-companion-root';
  const APP_BASE = 'https://solshield-smoky.vercel.app';
  const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const QUOTE_MINTS = new Set([
    'So11111111111111111111111111111111111111112',
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'
  ]);

  let currentKey = '';
  let dismissedKey = '';
  let expanded = false;
  let tradeUsd = 500;
  let latestShield = null;
  let latestError = null;
  let loading = false;

  function pickMint(candidates) {
    const valid = candidates
      .filter((c) => typeof c === 'string' && BASE58_RE.test(c.trim()))
      .map((c) => c.trim());
    if (valid.length === 0) return null;
    return valid.find((m) => !QUOTE_MINTS.has(m)) || valid[0];
  }

  function extractTargetFromPageUrl(rawUrl) {
    let url;
    try {
      url = new URL(rawUrl);
    } catch {
      return null;
    }
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const segs = url.pathname.split('/').filter(Boolean);
    const candidates = [];
    let maybePool = false;

    if (host === 'jup.ag') {
      for (const k of ['buy', 'outputMint', 'sell', 'inputMint']) {
        candidates.push(url.searchParams.get(k));
      }
      const si = segs.indexOf('swap');
      if (si !== -1 && segs[si + 1]) candidates.push(...segs[si + 1].split('-'));
      const ti = segs.indexOf('tokens');
      if (ti !== -1 && segs[ti + 1]) candidates.push(segs[ti + 1]);
    } else if (host === 'raydium.io') {
      for (const k of ['outputMint', 'outputCurrency', 'inputMint', 'inputCurrency']) {
        candidates.push(url.searchParams.get(k));
      }
    } else if (host === 'dexscreener.com') {
      if (segs[0]?.toLowerCase() === 'solana' && segs[1]) {
        maybePool = true;
        candidates.push(segs[1]);
      }
    } else if (host === 'pump.fun') {
      const ci = segs.indexOf('coin');
      candidates.push(ci !== -1 ? segs[ci + 1] : segs[0]);
    } else if (host === 'birdeye.so' && segs[0] === 'token' && segs[1]) {
      candidates.push(segs[1]);
    } else if (host === 'solscan.io' && segs[0] === 'token' && segs[1]) {
      candidates.push(segs[1]);
    } else if (host === 'geckoterminal.com' && segs[0]?.toLowerCase() === 'solana') {
      if (segs[1] === 'tokens' && segs[2]) candidates.push(segs[2]);
      if (segs[1] === 'pools' && segs[2]) {
        maybePool = true;
        candidates.push(segs[2]);
      }
    }

    const addr = pickMint(candidates);
    if (!addr) return null;
    return { mintOrPool: addr, maybePool };
  }

  function ensureShadowContainer() {
    let host = document.getElementById(ROOT_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = ROOT_ID;
      host.style.position = 'fixed';
      host.style.right = '16px';
      host.style.bottom = '16px';
      host.style.zIndex = '2147483640';
      document.documentElement.appendChild(host);
    }
    if (!host.shadowRoot) {
      host.attachShadow({ mode: 'open' });
    }
    return host.shadowRoot;
  }

  function clearWidget() {
    const host = document.getElementById(ROOT_ID);
    if (host) host.remove();
  }

  function verdictColors(verdict) {
    if (verdict === 'SAFE') return { dot: '#10B981', bg: '#ECFDF5', fg: '#047857' };
    if (verdict === 'CAUTION') return { dot: '#F59E0B', bg: '#FFFBEB', fg: '#B45309' };
    return { dot: '#EF4444', bg: '#FEF2F2', fg: '#DC2626' };
  }

  function node(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function renderWidget() {
    if (!currentKey || currentKey === dismissedKey) {
      clearWidget();
      return;
    }

    const root = ensureShadowContainer();
    root.replaceChildren();

    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; font-family: "Plus Jakarta Sans", system-ui, -apple-system, sans-serif; }
      .wrap { color: #0F172A; font-size: 13px; line-height: 1.4; }
      .pill { display: inline-flex; align-items: center; gap: 8px; background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 999px; padding: 8px 12px; box-shadow: 0 8px 24px rgba(15,23,42,0.16); cursor: pointer; font-weight: 600; color: #0F172A; }
      .pill:hover { border-color: #1D4ED8; }
      .dot { width: 9px; height: 9px; border-radius: 999px; flex-shrink: 0; }
      .close-btn { border: none; background: transparent; color: #64748B; cursor: pointer; font-size: 15px; line-height: 1; padding: 0 2px; margin-left: 4px; }
      .close-btn:hover { color: #0F172A; }
      .card { width: 320px; background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 14px; padding: 14px; box-shadow: 0 12px 32px rgba(15,23,42,0.2); }
      .card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
      .badge { padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
      .title { font-weight: 700; font-size: 14px; margin: 0 0 2px; }
      .headline { font-size: 12px; color: #475569; margin: 6px 0 10px; }
      .sizes { display: flex; gap: 6px; margin-bottom: 10px; }
      .size-btn { border: 1px solid #E2E8F0; background: #F1F4F8; color: #334155; border-radius: 6px; padding: 3px 8px; font-size: 11px; font-weight: 600; cursor: pointer; }
      .size-btn.active { background: #EFF6FF; color: #1D4ED8; border-color: #93C5FD; }
      .checks { display: flex; flex-direction: column; gap: 5px; margin-bottom: 10px; }
      .check-item { display: flex; justify-content: space-between; align-items: center; font-size: 11px; padding: 4px 8px; background: #F8FAFC; border-radius: 6px; border: 1px solid #E2E8F0; }
      .st { font-weight: 700; font-size: 10px; padding: 1px 6px; border-radius: 4px; }
      .st-PASS { background: #ECFDF5; color: #047857; }
      .st-WARN { background: #FFFBEB; color: #B45309; }
      .st-FAIL { background: #FEF2F2; color: #DC2626; }
      .st-UNKNOWN { background: #F1F4F8; color: #475569; }
      .footer { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding-top: 8px; border-top: 1px solid #E2E8F0; }
      .link { color: #1D4ED8; font-weight: 700; font-size: 12px; text-decoration: none; }
      .link:hover { text-decoration: underline; }
      .attrib { font-size: 10px; color: #64748B; }
    `;

    const wrap = node('div', 'wrap');

    if (!expanded) {
      const pill = node('div', 'pill');
      const colors = latestShield ? verdictColors(latestShield.verdict) : { dot: '#1D4ED8' };
      const dot = node('span', 'dot');
      dot.style.background = colors.dot;

      let label = 'SolShield · Checking token...';
      if (latestError) {
        label = 'SolShield · Token check unavailable';
      } else if (!loading && latestShield) {
        const impact = latestShield.bestPool?.impact ? `${latestShield.bestPool.impact.impactPct.toFixed(2)}% impact` : '--';
        label = `SolShield · ${latestShield.symbol} · ${latestShield.verdict} ${latestShield.score}/100 · ${impact}`;
      }

      const dismiss = node('button', 'close-btn', '×');
      dismiss.type = 'button';
      dismiss.title = 'Dismiss on this page';
      dismiss.addEventListener('click', (e) => {
        e.stopPropagation();
        dismissedKey = currentKey;
        clearWidget();
      });

      pill.append(dot, node('span', '', label), dismiss);
      pill.addEventListener('click', () => {
        expanded = true;
        renderWidget();
      });
      wrap.appendChild(pill);
    } else {
      const card = node('div', 'card');
      const top = node('div', 'card-top');
      top.appendChild(node('strong', 'title', latestShield ? `${latestShield.name} (${latestShield.symbol})` : 'SolShield Pre-Swap Check'));

      const controls = node('div');
      controls.style.display = 'flex';
      controls.style.alignItems = 'center';
      controls.style.gap = '6px';

      if (latestShield) {
        const colors = verdictColors(latestShield.verdict);
        const badge = node('span', 'badge', `${latestShield.verdict} · ${latestShield.score}/100`);
        badge.style.background = colors.bg;
        badge.style.color = colors.fg;
        controls.appendChild(badge);
      }

      const collapseBtn = node('button', 'close-btn', '−');
      collapseBtn.type = 'button';
      collapseBtn.title = 'Minimize';
      collapseBtn.addEventListener('click', () => {
        expanded = false;
        renderWidget();
      });
      controls.appendChild(collapseBtn);
      top.appendChild(controls);
      card.appendChild(top);

      if (loading) {
        card.appendChild(node('p', 'headline', 'Fetching CoinGecko Onchain safety checks...'));
      } else if (latestError) {
        card.appendChild(node('p', 'headline', latestError));
      } else if (latestShield) {
        card.appendChild(node('p', 'headline', latestShield.headline));

        const sizes = node('div', 'sizes');
        for (const usd of [100, 500, 2500]) {
          const btn = node('button', `size-btn${tradeUsd === usd ? ' active' : ''}`, `$${usd.toLocaleString('en-US')}`);
          btn.type = 'button';
          btn.addEventListener('click', () => {
            tradeUsd = usd;
            refreshCurrentTarget(true);
          });
          sizes.appendChild(btn);
        }
        card.appendChild(sizes);

        const checks = node('div', 'checks');
        for (const chk of (latestShield.checks || []).slice(0, 5)) {
          const row = node('div', 'check-item');
          row.append(node('span', '', chk.title), node('span', `st st-${chk.status}`, chk.status));
          checks.appendChild(row);
        }
        card.appendChild(checks);

        const footer = node('div', 'footer');
        const link = node('a', 'link', 'Open Full Report ->');
        link.href = `${APP_BASE}/?token=${encodeURIComponent(latestShield.mint)}&tradeUsd=${encodeURIComponent(tradeUsd)}`;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        footer.append(link, node('span', 'attrib', 'Data: CoinGecko'));
        card.appendChild(footer);
      }

      wrap.appendChild(card);
    }

    root.append(style, wrap);
  }

  function refreshCurrentTarget(forceReload = false) {
    const target = extractTargetFromPageUrl(window.location.href);
    if (!target) {
      currentKey = '';
      latestShield = null;
      latestError = null;
      clearWidget();
      return;
    }

    const nextKey = `${target.mintOrPool}:${target.maybePool}`;
    if (!forceReload && nextKey === currentKey) {
      return;
    }
    if (nextKey !== currentKey) {
      dismissedKey = '';
      expanded = false;
    }

    currentKey = nextKey;
    loading = true;
    latestError = null;
    renderWidget();

    chrome.runtime.sendMessage(
      {
        type: 'SOLSHIELD_RESOLVE_AND_SHIELD',
        mintOrPool: target.mintOrPool,
        maybePool: target.maybePool,
        tradeUsd
      },
      (response) => {
        if (currentKey !== nextKey) return;
        loading = false;
        if (chrome.runtime.lastError || !response?.ok) {
          latestError = response?.error || chrome.runtime.lastError?.message || 'Unable to check token';
        } else {
          latestShield = response.data;
          latestError = null;
        }
        renderWidget();
      }
    );
  }

  refreshCurrentTarget();
  window.addEventListener('popstate', () => refreshCurrentTarget());
  window.addEventListener('hashchange', () => refreshCurrentTarget());
  setInterval(() => refreshCurrentTarget(), 1000);
})();
