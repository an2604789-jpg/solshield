const APP_BASE = 'https://solshield-smoky.vercel.app';
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const QUOTE_MINTS = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'
]);

const els = {
  searchForm: document.getElementById('searchForm'),
  queryInput: document.getElementById('queryInput'),
  candidatesHost: document.getElementById('candidatesHost'),
  resultHost: document.getElementById('resultHost'),
  openAppLink: document.getElementById('openAppLink')
};

let tradeUsd = 500;
let activeMint = null;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function fmtUsd(n, digits = 2) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '--';
  const num = Number(n);
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `$${abs.toLocaleString('en-US', { maximumFractionDigits: digits })}`;
  if (abs > 0 && abs < 0.01) return `$${abs.toPrecision(4)}`;
  return `$${abs.toFixed(digits)}`;
}

function sendBgMessage(payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response?.ok) {
        reject(new Error(response?.error || 'Request failed'));
        return;
      }
      resolve(response.data);
    });
  });
}

function extractUrlTarget(rawUrl) {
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
    for (const k of ['buy', 'outputMint', 'sell', 'inputMint']) candidates.push(url.searchParams.get(k));
    const si = segs.indexOf('swap');
    if (si !== -1 && segs[si + 1]) candidates.push(...segs[si + 1].split('-'));
    const ti = segs.indexOf('tokens');
    if (ti !== -1 && segs[ti + 1]) candidates.push(segs[ti + 1]);
  } else if (host === 'raydium.io') {
    for (const k of ['outputMint', 'outputCurrency', 'inputMint', 'inputCurrency']) candidates.push(url.searchParams.get(k));
  } else if (host === 'dexscreener.com' && segs[0]?.toLowerCase() === 'solana' && segs[1]) {
    maybePool = true;
    candidates.push(segs[1]);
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
  } else {
    for (const val of url.searchParams.values()) candidates.push(val);
    for (const seg of segs) candidates.push(seg, ...seg.split('-'));
  }

  const valid = candidates.filter((c) => typeof c === 'string' && BASE58_RE.test(c.trim())).map((c) => c.trim());
  if (valid.length === 0) return null;
  const addr = valid.find((m) => !QUOTE_MINTS.has(m)) || valid[0];
  return { mintOrPool: addr, maybePool };
}

function renderShield(shield) {
  activeMint = shield.mint;
  els.openAppLink.href = `${APP_BASE}/?token=${encodeURIComponent(shield.mint)}&tradeUsd=${encodeURIComponent(tradeUsd)}`;
  els.resultHost.replaceChildren();

  const verdictKey = shield.verdict === 'SAFE' ? 'SAFE' : shield.verdict === 'CAUTION' ? 'CAUTION' : 'RISK';
  const top = el('div', 'verdict-row');
  const titleBlock = el('div');
  titleBlock.append(
    el('strong', '', `${shield.name} (${shield.symbol})`),
    el('div', 'muted', `${shield.mint.slice(0, 6)}...${shield.mint.slice(-4)}`)
  );
  const scoreBlock = el('div');
  scoreBlock.append(
    el('span', `pill pill-${verdictKey}`, shield.verdict),
    el('div', 'score', `${shield.score}/100`)
  );
  top.append(titleBlock, scoreBlock);

  const metrics = el('div', 'metrics');
  const impact = shield.bestPool?.impact ? `${shield.bestPool.impact.impactPct.toFixed(2)}%` : '--';
  for (const [lbl, val] of [
    ['Price', fmtUsd(shield.priceUsd, 4)],
    ['Liquidity', fmtUsd(shield.totalReserveUsd, 0)],
    [`Impact ($${shield.tradeUsd})`, impact]
  ]) {
    const box = el('div', 'metric-box');
    box.append(el('div', 'm-label', lbl), el('div', 'm-val', val));
    metrics.appendChild(box);
  }

  const checks = el('div', 'checks');
  for (const chk of shield.checks || []) {
    const row = el('div', 'check-row');
    row.append(el('span', '', chk.title), el('span', `tag tag-${chk.status}`, chk.status));
    checks.appendChild(row);
  }

  els.resultHost.append(top, el('p', 'headline', shield.headline), metrics, checks);
}

function renderCandidates(results, currentMint) {
  els.candidatesHost.replaceChildren();
  if (!results || results.length <= 1) {
    els.candidatesHost.hidden = true;
    return;
  }
  els.candidatesHost.hidden = false;
  for (const item of results) {
    const btn = el('button', `cand-btn${item.mint === currentMint ? ' active' : ''}`, `${item.symbol} (${fmtUsd(item.topReserveUsd, 0)})`);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      renderCandidates(results, item.mint);
      runMintCheck(item.mint);
    });
    els.candidatesHost.appendChild(btn);
  }
}

async function runMintCheck(mint) {
  els.resultHost.replaceChildren(el('div', 'muted', 'Running CoinGecko Onchain checks...'));
  try {
    const shield = await sendBgMessage({ type: 'SOLSHIELD_FETCH_TOKEN', mint, tradeUsd });
    renderShield(shield);
  } catch (err) {
    els.resultHost.replaceChildren(el('div', 'muted', err.message));
  }
}

async function runInput(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return;
  els.candidatesHost.hidden = true;
  els.resultHost.replaceChildren(el('div', 'muted', 'Checking token...'));

  try {
    if (BASE58_RE.test(trimmed)) {
      const shield = await sendBgMessage({ type: 'SOLSHIELD_FETCH_TOKEN', mint: trimmed, tradeUsd });
      renderShield(shield);
      return;
    }
    const looksLikeUrl =
      /^https?:\/\//i.test(trimmed) ||
      /^(?:www\.)?(?:jup\.ag|raydium\.io|dexscreener\.com|pump\.fun|solscan\.io|birdeye\.so|geckoterminal\.com)(?:\/|$)/i.test(trimmed);
    if (looksLikeUrl) {
      const target = extractUrlTarget(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
      if (!target) {
        els.resultHost.replaceChildren(el('div', 'muted', 'No Solana mint address found in that URL.'));
        return;
      }
      const shield = await sendBgMessage({
        type: 'SOLSHIELD_RESOLVE_AND_SHIELD',
        mintOrPool: target.mintOrPool,
        maybePool: target.maybePool,
        tradeUsd
      });
      renderShield(shield);
      return;
    }

    const searchQuery = trimmed.replace(/^\$+/, '').trim();
    const searchPayload = await sendBgMessage({ type: 'SOLSHIELD_SEARCH', query: searchQuery, limit: 5 });
    const results = searchPayload?.results || [];
    if (results.length === 0) {
      els.resultHost.replaceChildren(el('div', 'muted', `No Solana tokens matched "${trimmed}".`));
      return;
    }
    renderCandidates(results, results[0].mint);
    await runMintCheck(results[0].mint);
  } catch (err) {
    els.resultHost.replaceChildren(el('div', 'muted', err.message));
  }
}

for (const btn of document.querySelectorAll('.size-btn')) {
  btn.addEventListener('click', () => {
    tradeUsd = Number(btn.dataset.size) || 500;
    for (const b of document.querySelectorAll('.size-btn')) {
      b.classList.toggle('active', Number(b.dataset.size) === tradeUsd);
    }
    if (activeMint) {
      runMintCheck(activeMint);
    }
  });
}

els.searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  runInput(els.queryInput.value);
});

chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
  const activeUrl = tabs?.[0]?.url || '';
  const target = extractUrlTarget(activeUrl);
  if (target) {
    els.queryInput.value = target.mintOrPool;
    try {
      const shield = await sendBgMessage({
        type: 'SOLSHIELD_RESOLVE_AND_SHIELD',
        mintOrPool: target.mintOrPool,
        maybePool: target.maybePool,
        tradeUsd
      });
      renderShield(shield);
      return;
    } catch {
      // Fallback to default prompt below
    }
  }
  els.resultHost.replaceChildren(
    el('div', 'muted', 'Open any Jupiter, Raydium, DexScreener, or Pump.fun token page, or search a token name/mint above.')
  );
});
