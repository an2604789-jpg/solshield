import { renderDistributionSvg, renderHolderTrendSvg } from './charts.js';
import { connectBrowserWallet, renderBlinkCard } from './blink.js';
import { downloadTokenShareCard, downloadWalletShareCard } from './share-card.js';

const BASE58_CLIENT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const COMMON_QUOTE_MINTS = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'
]);
const KNOWN_DEX_HOST_RE = /^(?:www\.)?(?:jup\.ag|raydium\.io|dexscreener\.com|pump\.fun|solscan\.io|birdeye\.so|geckoterminal\.com)(?:\/|$)/i;

const state = {
  mode: 'auto',
  tradeUsd: 500,
  lastAddress: '',
  lastKind: null,
  lastQuery: '',
  lastCandidates: null,
  wallet: { address: null, name: null }
};

const els = {
  statusBadge: document.getElementById('statusBadge'),
  connectWalletBtn: document.getElementById('connectWalletBtn'),
  useConnectedWalletChip: document.getElementById('useConnectedWalletChip'),
  lookupForm: document.getElementById('lookupForm'),
  addressInput: document.getElementById('addressInput'),
  searchResultsRegion: document.getElementById('searchResultsRegion'),
  noticeRegion: document.getElementById('noticeRegion'),
  loadingRegion: document.getElementById('loadingRegion'),
  loadingText: document.getElementById('loadingText'),
  stageRegion: document.getElementById('stageRegion')
};

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

function fmtUsd(n, digits = 2) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '--';
  const num = Number(n);
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${abs.toLocaleString(undefined, { maximumFractionDigits: digits })}`;
  if (abs > 0 && abs < 0.01) return `${sign}$${abs.toPrecision(4)}`;
  return `${sign}$${abs.toFixed(digits)}`;
}

function shortenAddr(addr) {
  if (!addr || addr.length < 12) return addr || '';
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function setNotice(kind, titleText, bodyText, actionLabel = null, onAction = null) {
  els.noticeRegion.replaceChildren();
  const card = el('div', `notice-card notice-${kind}`);
  const copy = el('div');
  copy.append(el('p', 'notice-title', titleText), el('p', 'notice-body', bodyText));
  card.appendChild(copy);
  if (actionLabel && onAction) {
    const btn = el('button', 'btn btn-secondary btn-sm', actionLabel);
    btn.type = 'button';
    btn.addEventListener('click', onAction);
    card.appendChild(btn);
  }
  els.noticeRegion.appendChild(card);
  els.noticeRegion.classList.remove('hidden');
}

function clearNotice() {
  els.noticeRegion.classList.add('hidden');
  els.noticeRegion.replaceChildren();
}

function clearSearchCandidates() {
  state.lastCandidates = null;
  state.lastQuery = '';
  els.searchResultsRegion.classList.add('hidden');
  els.searchResultsRegion.replaceChildren();
}

function renderSearchCandidates(query, results, activeMint) {
  state.lastQuery = query;
  state.lastCandidates = results;
  els.searchResultsRegion.replaceChildren();
  if (!results || results.length === 0) {
    els.searchResultsRegion.classList.add('hidden');
    return;
  }

  const bar = el('div', 'search-results-bar');
  const titleRow = el('div', 'search-results-header');
  titleRow.append(
    el('span', 'control-label', `Matches for "${query}"${results.length > 1 ? ' (click to switch)' : ''}`),
    el('span', 'stat-label', 'Ranked by CoinGecko Solana pool depth')
  );

  const list = el('div', 'search-candidate-list');
  for (const item of results) {
    const btn = el(
      'button',
      `search-candidate-btn${item.mint === activeMint ? ' active' : ''}`
    );
    btn.type = 'button';
    const liqStr = item.topReserveUsd > 0 ? fmtUsd(item.topReserveUsd, 0) : 'Snapshot';
    btn.append(
      el('strong', '', item.symbol),
      el('span', 'candidate-name', ` ${item.name}`),
      el('span', 'candidate-meta mono', ` · ${liqStr} · ${item.topDex}`)
    );
    btn.addEventListener('click', () => {
      renderSearchCandidates(query, results, item.mint);
      runLookup(item.mint, 'token', { keepCandidates: true });
    });
    list.appendChild(btn);
  }

  bar.append(titleRow, list);
  els.searchResultsRegion.appendChild(bar);
  els.searchResultsRegion.classList.remove('hidden');
}

function pickPreferredSolanaAddress(candidates) {
  const valid = candidates.filter((c) => typeof c === 'string' && BASE58_CLIENT_RE.test(c.trim())).map((c) => c.trim());
  if (valid.length === 0) return null;
  return valid.find((addr) => !COMMON_QUOTE_MINTS.has(addr)) || valid[0];
}

function parseUserLookupInput(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { type: 'invalid', reason: 'Enter a token name, DEX URL, or Solana address.' };
  }
  if (BASE58_CLIENT_RE.test(trimmed)) {
    return { type: 'address', address: trimmed, kindHint: null, extractedFromUrl: false, maybePool: false, sourceHost: null };
  }
  if (/^https?:\/\//i.test(trimmed) || KNOWN_DEX_HOST_RE.test(trimmed)) {
    let parsed;
    try {
      parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    } catch {
      return { type: 'invalid', reason: 'No valid Solana token or wallet address found in that URL.' };
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const segs = parsed.pathname.split('/').map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    }).filter(Boolean);
    const candidates = [];
    let kindHint = null;
    let maybePool = false;

    if (host === 'jup.ag') {
      kindHint = 'token';
      for (const k of ['buy', 'outputMint', 'sell', 'inputMint']) candidates.push(parsed.searchParams.get(k));
      const si = segs.indexOf('swap');
      if (si !== -1 && segs[si + 1]) candidates.push(...segs[si + 1].split('-'));
      const ti = segs.indexOf('tokens');
      if (ti !== -1 && segs[ti + 1]) candidates.push(segs[ti + 1]);
    } else if (host === 'raydium.io') {
      kindHint = 'token';
      for (const k of ['outputMint', 'outputCurrency', 'inputMint', 'inputCurrency']) candidates.push(parsed.searchParams.get(k));
    } else if (host === 'pump.fun') {
      kindHint = 'token';
      const ci = segs.indexOf('coin');
      candidates.push(ci !== -1 ? segs[ci + 1] : segs[0]);
    } else if (host === 'solscan.io') {
      if (segs[0] === 'token' && segs[1]) { kindHint = 'token'; candidates.push(segs[1]); }
      else if (segs[0] === 'account' && segs[1]) { kindHint = 'wallet'; candidates.push(segs[1]); }
    } else if (host === 'birdeye.so' && segs[0] === 'token' && segs[1]) {
      kindHint = 'token';
      candidates.push(segs[1]);
    } else if (host === 'dexscreener.com' && segs[0]?.toLowerCase() === 'solana' && segs[1]) {
      kindHint = 'token';
      maybePool = true;
      candidates.push(segs[1]);
    } else if (host === 'geckoterminal.com' && segs[0]?.toLowerCase() === 'solana') {
      if (segs[1] === 'tokens' && segs[2]) { kindHint = 'token'; candidates.push(segs[2]); }
      else if (segs[1] === 'pools' && segs[2]) { kindHint = 'token'; maybePool = true; candidates.push(segs[2]); }
    }

    let address = pickPreferredSolanaAddress(candidates);
    if (!address) {
      const fallback = [...parsed.searchParams.values()];
      for (const seg of segs) {
        fallback.push(seg, ...seg.split('-'));
      }
      address = pickPreferredSolanaAddress(fallback);
    }
    if (!address) {
      return { type: 'invalid', reason: 'No valid Solana token or wallet address found in that URL.' };
    }
    return { type: 'address', address, kindHint, extractedFromUrl: true, maybePool, sourceHost: parsed.hostname };
  }

  if (/^0x[a-fA-F0-9]{10,}$/.test(trimmed)) {
    return { type: 'invalid', reason: 'EVM (0x...) addresses are not supported — enter a Solana token name or Base58 address.' };
  }

  const cleaned = trimmed.replace(/^\$+/, '').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > 48 || !/[a-zA-Z0-9]/.test(cleaned)) {
    return { type: 'invalid', reason: 'Enter at least 2 characters to search Solana tokens.' };
  }
  return { type: 'query', query: cleaned };
}

function buildVerdictActions({ onSharePng, shareUrl }) {
  const row = el('div', 'verdict-actions');
  const shareBtn = el('button', 'btn btn-secondary btn-sm', 'Save PNG share card');
  shareBtn.type = 'button';
  shareBtn.addEventListener('click', () => {
    try {
      onSharePng();
      shareBtn.textContent = 'Saved PNG!';
      setTimeout(() => { shareBtn.textContent = 'Save PNG share card'; }, 2000);
    } catch (err) {
      setNotice('error', 'Share card export failed', err?.message || 'Unable to generate PNG image.');
    }
  });

  const copyBtn = el('button', 'btn btn-secondary btn-sm', 'Copy link');
  copyBtn.type = 'button';
  copyBtn.addEventListener('click', async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => { copyBtn.textContent = 'Copy link'; }, 2000);
      } else {
        setNotice('info', 'Shareable URL', shareUrl);
      }
    } catch {
      setNotice('info', 'Shareable URL', shareUrl);
    }
  });

  row.append(shareBtn, copyBtn);
  return row;
}

function setLoading(isLoading, message = 'Fetching CoinGecko on-chain checks...') {
  els.loadingText.textContent = message;
  els.loadingRegion.classList.toggle('hidden', !isLoading);
}

function setMode(nextMode) {
  state.mode = nextMode;
  for (const btn of document.querySelectorAll('.seg-btn')) {
    btn.classList.toggle('active', btn.dataset.mode === nextMode);
  }
}

function setTradeSize(nextUsd) {
  state.tradeUsd = nextUsd;
  for (const btn of document.querySelectorAll('.size-btn')) {
    btn.classList.toggle('active', Number(btn.dataset.size) === nextUsd);
  }
}

function renderEmptyLanding(health) {
  els.stageRegion.replaceChildren();
  const guide = el('div', 'empty-guide');
  guide.append(
    el('h2', 'card-title', health.mode === 'setup_required' ? 'Connect your CoinGecko Analyst key to run live checks' : 'Ready to inspect a Solana token or wallet'),
    el(
      'p',
      'card-caption',
      health.mode === 'setup_required'
        ? 'No COINGECKO_API_KEY was found in .env and no captured snapshots exist in data/snapshots.json. Add your key in .env and restart the server, or run npm run capture.'
        : 'Choose a preset above, search any token by name (like POPCAT or JUP), paste a DEX link, or enter a Solana address.'
    )
  );

  const grid = el('div', 'empty-guide-grid');
  const cards = [
    ['1. Pre-Swap Safety Check', 'Scores mint/freeze authorities, pool depth impact at your chosen trade size, top-10 concentration, and 7-day holder growth.'],
    ['2. Wallet Slippage Receipt', 'Compares your wallet’s recent Solana swaps against 1-minute pool OHLCV candles and flags deeper pools available today.'],
    ['3. Solana Actions Stamp', 'Exposes /actions.json and /api/actions/shield to serialize an immutable SPL Memo v2 check on mainnet.']
  ];
  for (const [heading, desc] of cards) {
    const box = el('div', 'mini-feature');
    box.append(el('h3', '', heading), el('p', '', desc));
    grid.appendChild(box);
  }
  guide.appendChild(grid);
  els.stageRegion.appendChild(guide);
}

async function handleConnectWallet() {
  try {
    const connected = await connectBrowserWallet();
    state.wallet = { address: connected.address, name: connected.name };
    els.connectWalletBtn.textContent = `${connected.name}: ${shortenAddr(connected.address)}`;
    els.useConnectedWalletChip.classList.remove('hidden');
    els.useConnectedWalletChip.textContent = `Audit ${shortenAddr(connected.address)}`;
    return state.wallet;
  } catch (err) {
    setNotice('warning', 'Wallet unavailable', err.message);
    return null;
  }
}

function renderTokenShield(shield) {
  els.stageRegion.replaceChildren();

  const verdictClass =
    shield.verdict === 'SAFE' ? 'safe' : shield.verdict === 'CAUTION' ? 'caution' : 'risk';

  const hero = el('article', `verdict-hero verdict-${verdictClass}`);
  const top = el('div', 'verdict-top');

  const idBox = el('div', 'token-identity');
  if (shield.imageUrl) {
    const img = document.createElement('img');
    img.src = shield.imageUrl;
    img.alt = '';
    img.className = 'token-avatar';
    img.addEventListener('error', () => img.remove());
    idBox.appendChild(img);
  }
  const idCopy = el('div');
  const titleHeading = el('h2', 'token-name', `${shield.name} (${shield.symbol})`);
  const metaLine = el(
    'div',
    'token-meta mono',
    `${shortenAddr(shield.mint)} · Source: ${shield.dataSource.toUpperCase()}${shield.gtScore !== null ? ` · GT Score ${Number(shield.gtScore).toFixed(1)}` : ''}`
  );
  idCopy.append(titleHeading, metaLine);
  idBox.appendChild(idCopy);

  const scoreBox = el('div', 'verdict-score-box');
  scoreBox.append(
    el('span', `verdict-pill pill-${verdictClass}`, shield.verdict),
    el('div', 'score-readout num', `${shield.score} / 100`)
  );

  top.append(idBox, scoreBox);
  hero.append(
    top,
    el('p', 'verdict-headline', shield.headline),
    buildVerdictActions({
      onSharePng: () => downloadTokenShareCard(shield),
      shareUrl: `${window.location.origin}/?token=${encodeURIComponent(shield.mint)}&tradeUsd=${encodeURIComponent(shield.tradeUsd)}`
    })
  );

  const stats = el('div', 'stat-strip');
  const metrics = [
    ['Spot Price', fmtUsd(shield.priceUsd, 4)],
    ['FDV', fmtUsd(shield.fdvUsd, 0)],
    ['24h Volume', fmtUsd(shield.volume24hUsd, 0)],
    ['Total Liquidity', fmtUsd(shield.totalReserveUsd, 0)],
    [`Est. Impact ($${shield.tradeUsd.toLocaleString()})`, shield.bestPool ? `${shield.bestPool.impact.impactPct.toFixed(2)}%` : '--']
  ];
  for (const [label, val] of metrics) {
    const item = el('div');
    item.append(el('div', 'stat-label', label), el('div', 'stat-value num', val));
    stats.appendChild(item);
  }
  hero.appendChild(stats);
  els.stageRegion.appendChild(hero);

  // Two-column details: Checks + Charts/Concentration
  const grid = el('div', 'grid-two');

  const checksCard = el('div', 'card');
  checksCard.append(
    el('h3', 'card-title', '5 Safety & Execution Checks'),
    el('p', 'card-caption', 'Evaluated from CoinGecko on-chain contract, pool, holder, and recent trade feeds.')
  );
  const checksList = el('div', 'checks-list');
  for (const c of shield.checks) {
    const row = el('div', 'check-row');
    const left = el('div');
    left.append(
      el('div', 'check-title', c.title),
      el('p', 'check-summary', c.summary),
      el('p', 'check-detail', c.detail)
    );
    row.append(left, el('span', `badge-tag tag-${c.status}`, c.status));
    checksList.appendChild(row);
  }
  checksCard.appendChild(checksList);

  const sideCol = el('div', 'checks-list');
  const chartCard = el('div', 'card');
  chartCard.append(el('h3', 'card-title', '7-Day Holder Trajectory'));
  const holderChartContainer = el('div');
  renderHolderTrendSvg(holderChartContainer, shield.holderTrend);
  chartCard.appendChild(holderChartContainer);

  const distCard = el('div', 'card');
  distCard.append(
    el('h3', 'card-title', 'Holder Distribution'),
    el(
      'p',
      'card-caption',
      shield.concentration?.holdersCount
        ? `${shield.concentration.holdersCount.toLocaleString()} total wallets on Solana`
        : 'Supply tier breakdown'
    )
  );
  const distContainer = el('div');
  renderDistributionSvg(distContainer, shield.concentration?.distribution);
  distCard.appendChild(distContainer);

  sideCol.append(chartCard, distCard);
  grid.append(checksCard, sideCol);
  els.stageRegion.appendChild(grid);

  // Pool Depth Comparison
  const poolsCard = el('div', 'card');
  poolsCard.append(
    el('h3', 'card-title', 'Pool Depth & Estimated Price Impact'),
    el(
      'p',
      'card-caption',
      shield.poolSavingsUsd > 0
        ? `Routing a $${shield.tradeUsd.toLocaleString()} swap through the deepest Solana pool instead of the shallowest listed pool saves an estimated ${fmtUsd(shield.poolSavingsUsd)}.`
        : `Constant-product impact estimate for a $${shield.tradeUsd.toLocaleString()} trade across active Solana pools.`
    )
  );

  if (shield.pools.length === 0) {
    poolsCard.appendChild(el('p', 'card-caption', 'No active Solana DEX pools returned.'));
  } else {
    const wrap = el('div', 'table-wrap');
    const table = el('table');
    const thead = el('thead');
    const hr = el('tr');
    for (const h of ['Pool', 'DEX', 'Reserve USD', '24h Vol', `Est. Impact ($${shield.tradeUsd})`]) {
      hr.appendChild(el('th', '', h));
    }
    thead.appendChild(hr);
    const tbody = el('tbody');
    for (const p of shield.pools) {
      const tr = el('tr');
      tr.append(
        el('td', 'mono', p.name),
        el('td', '', p.dex),
        el('td', 'num', fmtUsd(p.reserveUsd, 0)),
        el('td', 'num', fmtUsd(p.volume24hUsd, 0))
      );
      const impactTd = el('td', 'num');
      const track = el('span', 'impact-bar-track');
      const fill = el('span', 'impact-bar-fill');
      fill.style.width = `${Math.min(100, Math.max(4, p.impact.impactPct * 4))}%`;
      track.appendChild(fill);
      impactTd.append(track, document.createTextNode(`${p.impact.impactPct.toFixed(2)}% (${p.impact.impactBps} bps)`));
      tr.appendChild(impactTd);
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);
    wrap.appendChild(table);
    poolsCard.appendChild(wrap);
  }
  els.stageRegion.appendChild(poolsCard);

  // Solana Blink card
  const blinkHost = el('div');
  els.stageRegion.appendChild(blinkHost);
  renderBlinkCard(blinkHost, {
    shield,
    walletState: state.wallet,
    onConnectWallet: handleConnectWallet
  });
}

function renderWalletReceipt(receipt) {
  els.stageRegion.replaceChildren();

  const hero = el('article', 'receipt-hero');
  const top = el('div', 'receipt-headline-row');
  const left = el('div');
  left.append(
    el('span', 'verdict-pill pill-neutral', `WALLET SLIPPAGE RECEIPT · ${receipt.dataSource.toUpperCase()}`),
    el('p', 'cost-big num', `Total adverse slippage: ${fmtUsd(receipt.totalSlippageCostUsd)}`),
    el('p', 'card-caption mono', `Address: ${receipt.address}`)
  );
  const right = el('div', 'verdict-score-box');
  right.append(
    el('div', 'stat-label', 'Audited swaps (matched OHLCV)'),
    el('div', 'stat-value num', `${receipt.matchedSwapsCount} / ${receipt.auditedSwapsCount}`)
  );
  top.append(left, right);
  hero.append(
    top,
    buildVerdictActions({
      onSharePng: () => downloadWalletShareCard(receipt),
      shareUrl: `${window.location.origin}/?wallet=${encodeURIComponent(receipt.address)}`
    })
  );

  const stats = el('div', 'stat-strip');
  const metrics = [
    ['Portfolio Value', fmtUsd(receipt.totalValueUsd, 2)],
    ['Realized PnL', fmtUsd(receipt.realizedPnlUsd, 2)],
    ['Unrealized PnL', fmtUsd(receipt.unrealizedPnlUsd, 2)],
    ['Swaps w/ Deeper Pool Today', String(receipt.deeperPoolCount)],
    ['Holdings w/ Authority Risk', String(receipt.riskyHoldings.length)]
  ];
  for (const [label, val] of metrics) {
    const item = el('div');
    item.append(el('div', 'stat-label', label), el('div', 'stat-value num', val));
    stats.appendChild(item);
  }
  hero.appendChild(stats);
  els.stageRegion.appendChild(hero);

  // Swaps breakdown
  const swapsCard = el('div', 'card');
  swapsCard.append(
    el('h3', 'card-title', 'Recent Swap Execution vs. 1-Minute Pool OHLCV'),
    el('p', 'card-caption', 'Adverse execution measures how much worse your swap filled relative to that minute’s pool opening price. Pool comparison uses current Solana top_pools liquidity.')
  );
  if (receipt.swaps.length === 0) {
    swapsCard.appendChild(el('p', 'card-caption', 'No recent non-anomalous Solana swaps returned for this wallet.'));
  } else {
    const wrap = el('div', 'table-wrap');
    const table = el('table');
    const thead = el('thead');
    const hr = el('tr');
    for (const h of ['Pair / Time', 'Side & Volume', 'Exec vs 1m Open', 'Slippage', 'Adverse Cost', 'Pool Route Hint']) {
      hr.appendChild(el('th', '', h));
    }
    thead.appendChild(hr);
    const tbody = el('tbody');
    for (const s of receipt.swaps) {
      const tr = el('tr');
      const pairTd = el('td');
      pairTd.append(
        el('div', 'mono', s.pairLabel || shortenAddr(s.poolAddress)),
        el('div', 'stat-label mono', `${s.poolDex} · ${String(s.blockTimestamp).slice(0, 16).replace('T', ' ')}`)
      );
      const sideTd = el('td', 'num', `${String(s.kind).toUpperCase()} ${fmtUsd(s.volumeUsd, 0)}`);
      const priceTd = el(
        'td',
        'num',
        s.matched ? `${fmtUsd(s.execPriceUsd, 4)} vs ${fmtUsd(s.benchmarkUsd, 4)}` : 'OHLCV unavailable'
      );
      const bpsTd = el('td', 'num');
      if (s.matched) {
        const cls =
          s.slippageBps > 150 ? 'tag-FAIL' :
          s.slippageBps > 25 ? 'tag-WARN' :
          s.slippageBps > 0 ? 'tag-UNKNOWN' : 'tag-PASS';
        bpsTd.appendChild(el('span', `badge-tag ${cls}`, `${s.slippageBps > 0 ? '+' : ''}${s.slippageBps} bps`));
      } else {
        bpsTd.textContent = '--';
      }
      const costTd = el('td', 'num', s.matched ? fmtUsd(s.adverseCostUsd, 2) : '--');
      const routeTd = el('td');
      if (s.deeperPool) {
        routeTd.appendChild(
          el('div', 'check-detail', `Deeper pool today: ${s.deeperPool.dex} (${fmtUsd(s.deeperPool.currentReserveUsd, 0)})`)
        );
      } else {
        routeTd.appendChild(el('span', 'stat-label', 'Optimal among top pools'));
      }
      if (s.inspectMint) {
        const inspectBtn = el('button', 'btn btn-secondary btn-sm', `Shield ${s.targetSymbol || shortenAddr(s.inspectMint)}`);
        inspectBtn.type = 'button';
        inspectBtn.style.marginTop = '4px';
        inspectBtn.addEventListener('click', () => runLookup(s.inspectMint, 'token'));
        routeTd.appendChild(inspectBtn);
      }
      tr.append(pairTd, sideTd, priceTd, bpsTd, costTd, routeTd);
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);
    wrap.appendChild(table);
    swapsCard.appendChild(wrap);
  }
  els.stageRegion.appendChild(swapsCard);

  // Holdings risk
  const holdCard = el('div', 'card');
  holdCard.append(
    el('h3', 'card-title', 'Holdings Contract Authority Audit'),
    el('p', 'card-caption', 'Flags held tokens where Mint or Freeze authority remains enabled or liquidity is under $5,000.')
  );
  if (receipt.holdings.length === 0) {
    holdCard.appendChild(el('p', 'card-caption', 'No Solana token holdings returned for this wallet.'));
  } else {
    const list = el('div', 'checks-list');
    for (const h of receipt.holdings) {
      const row = el('div', 'check-row');
      const info = el('div');
      const flags = [];
      if (h.mintAuthorityActive) flags.push('Mint authority ACTIVE');
      if (h.freezeAuthorityActive) flags.push('Freeze authority ACTIVE');
      if (h.devHoldingPct >= 10) flags.push(`Dev ${h.devHoldingPct}%`);
      if (flags.length === 0) flags.push(h.hasHazard ? 'Low liquidity risk' : 'No active authority flags in top audit');
      info.append(
        el('div', 'check-title', `${h.name} (${h.symbol}) — ${fmtUsd(h.valueUsd, 2)}`),
        el('p', 'check-detail', flags.join(' · '))
      );
      const right = el('div');
      const tag = el('span', `badge-tag ${h.hasHazard ? 'tag-FAIL' : 'tag-PASS'}`, h.hasHazard ? 'RISK' : 'OK');
      right.appendChild(tag);
      row.append(info, right);
      list.appendChild(row);
    }
    holdCard.appendChild(list);
  }
  els.stageRegion.appendChild(holdCard);
}

async function runLookup(rawInput, overrideMode = null, { keepCandidates = false } = {}) {
  const parsed = parseUserLookupInput(rawInput);
  if (parsed.type === 'invalid') {
    setNotice('warning', 'Check your input', parsed.reason);
    return;
  }

  if (!keepCandidates) {
    clearSearchCandidates();
  }
  clearNotice();

  let addr = '';
  let chosenMode = overrideMode || state.mode;
  let infoBanner = null;

  setLoading(true, 'Resolving input and fetching CoinGecko data...');

  try {
    if (parsed.type === 'query') {
      els.addressInput.value = parsed.query;
      setLoading(true, `Searching Solana tokens matching "${parsed.query}"...`);
      const sRes = await fetch(`/api/shield/search?q=${encodeURIComponent(parsed.query)}&limit=6`);
      const sJson = await sRes.json();
      if (!sRes.ok) {
        throw Object.assign(new Error(sJson.message || 'Token search failed'), { code: sJson.error, setupHint: sJson.setupHint });
      }
      if (!sJson.results || sJson.results.length === 0) {
        setNotice(
          'warning',
          'No matching Solana token',
          `No Solana pool or token matched "${parsed.query}". Try a ticker or paste a 32-byte mint address.`
        );
        return;
      }
      addr = sJson.results[0].mint;
      chosenMode = 'token';
      renderSearchCandidates(sJson.query || parsed.query, sJson.results, addr);
    } else {
      addr = parsed.address;
      if (parsed.extractedFromUrl) {
        if (parsed.maybePool) {
          try {
            const pRes = await fetch(`/api/shield/search?q=${encodeURIComponent(addr)}&limit=3`);
            if (pRes.ok) {
              const pJson = await pRes.json();
              if (pJson?.results?.[0]?.mint) {
                addr = pJson.results[0].mint;
              }
            }
          } catch {
            // Fall through using extracted address directly
          }
        }
        chosenMode = overrideMode || parsed.kindHint || state.mode;
        infoBanner = `Extracted Solana address (${shortenAddr(addr)}) from ${parsed.sourceHost}`;
      }
    }

    state.lastAddress = addr;
    if (parsed.type === 'address') {
      els.addressInput.value = addr;
    }

    let targetKind = chosenMode;
    let fallbackNotice = false;

    if (chosenMode === 'auto') {
      const res = await fetch(`/api/shield/resolve/${encodeURIComponent(addr)}?mode=auto`);
      const resolved = await res.json();
      if (!res.ok) {
        throw Object.assign(new Error(resolved.message || 'Lookup failed'), { code: resolved.error, setupHint: resolved.setupHint });
      }
      targetKind = resolved.kind;
      fallbackNotice = Boolean(resolved.fallbackNotice);
    }

    if (targetKind === 'token') {
      setLoading(true, `Running 5-part Token Shield for ${shortenAddr(addr)}...`);
      const res = await fetch(`/api/shield/token/${encodeURIComponent(addr)}?tradeUsd=${state.tradeUsd}`);
      const payload = await res.json();
      if (!res.ok) {
        throw Object.assign(new Error(payload.message || 'Token check failed'), { code: payload.error, setupHint: payload.setupHint });
      }
      if (payload.dataSource === 'snapshot') {
        setNotice(
          'warning',
          'Snapshot Demo Mode',
          `Showing captured CoinGecko responses (${payload.capturedAt || 'verified snapshot'}). Add COINGECKO_API_KEY in .env for live arbitrary queries.`
        );
      } else if (infoBanner) {
        setNotice('info', 'DEX / Explorer Link Detected', infoBanner);
      }
      renderTokenShield(payload);
      state.lastKind = 'token';
    } else {
      if (fallbackNotice) {
        setNotice(
          'warning',
          'Not indexed as a Solana token — audited as wallet',
          'This address was not found in CoinGecko token metadata. If you pasted an unindexed newly launched SPL mint, inspect it directly as a token.',
          'Switch to Token Check',
          () => runLookup(addr, 'token')
        );
      } else if (infoBanner) {
        setNotice('info', 'Explorer Link Detected', infoBanner);
      }
      setLoading(true, `Auditing wallet swaps and minute-OHLCV slippage for ${shortenAddr(addr)}...`);
      const res = await fetch(`/api/shield/wallet/${encodeURIComponent(addr)}`);
      const payload = await res.json();
      if (!res.ok) {
        throw Object.assign(new Error(payload.message || 'Wallet audit failed'), { code: payload.error, setupHint: payload.setupHint });
      }
      renderWalletReceipt(payload);
      state.lastKind = 'wallet';
    }
  } catch (err) {
    const isSetup = err.code === 'API_KEY_REQUIRED';
    setNotice(
      isSetup ? 'setup' : 'error',
      isSetup ? 'CoinGecko Analyst API key required' : 'Lookup error',
      err.setupHint ? `${err.message} ${err.setupHint}` : err.message
    );
  } finally {
    setLoading(false);
  }
}

async function boot() {
  for (const btn of document.querySelectorAll('.seg-btn')) {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  }
  for (const btn of document.querySelectorAll('.size-btn')) {
    btn.addEventListener('click', () => {
      setTradeSize(Number(btn.dataset.size));
      if (state.lastAddress && state.lastKind === 'token') {
        runLookup(state.lastAddress, 'token', { keepCandidates: true });
      }
    });
  }
  for (const chip of document.querySelectorAll('.chip[data-address]')) {
    chip.addEventListener('click', () => {
      runLookup(chip.dataset.address, chip.dataset.kind);
    });
  }

  els.connectWalletBtn.addEventListener('click', handleConnectWallet);
  els.useConnectedWalletChip.addEventListener('click', () => {
    if (state.wallet.address) {
      setMode('wallet');
      runLookup(state.wallet.address, 'wallet');
    }
  });
  els.lookupForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runLookup(els.addressInput.value);
  });

  let health = { mode: 'setup_required' };
  try {
    const res = await fetch('/api/health');
    if (res.ok) health = await res.json();
  } catch {
    health = { mode: 'setup_required' };
  }

  if (health.mode === 'live') {
    els.statusBadge.textContent = 'LIVE · CoinGecko Pro';
    els.statusBadge.className = 'status-badge status-live';
  } else if (health.mode === 'snapshot') {
    els.statusBadge.textContent = 'SNAPSHOT DEMO';
    els.statusBadge.className = 'status-badge status-snapshot';
  } else {
    els.statusBadge.textContent = 'SETUP NEEDED';
    els.statusBadge.className = 'status-badge status-setup';
  }

  const params = new URLSearchParams(window.location.search);
  const initialMint = params.get('token');
  const initialWallet = params.get('wallet');
  const initialAddr = params.get('address');
  const initialQuery = params.get('q');
  if (params.get('tradeUsd')) {
    setTradeSize(Number(params.get('tradeUsd')) || 500);
  }
  if (initialMint) {
    setMode('token');
    await runLookup(initialMint, 'token');
  } else if (initialWallet) {
    setMode('wallet');
    await runLookup(initialWallet, 'wallet');
  } else if (initialAddr) {
    await runLookup(initialAddr, 'auto');
  } else if (initialQuery) {
    await runLookup(initialQuery, 'token');
  } else {
    renderEmptyLanding(health);
  }
}

boot();
