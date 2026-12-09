const SANS_FONT = '"Plus Jakarta Sans", "Segoe UI", system-ui, -apple-system, sans-serif';
const MONO_FONT = '"JetBrains Mono", Consolas, ui-monospace, monospace';

function fmtUsdCard(n, digits = 2) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '--';
  const num = Number(n);
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: digits })}`;
  if (abs > 0 && abs < 0.01) return `${sign}$${abs.toPrecision(4)}`;
  return `${sign}$${abs.toFixed(digits)}`;
}

function shortenAddr(addr) {
  if (!addr || addr.length < 12) return addr || '';
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.length > 0) {
    let last = lines[maxLines - 1];
    while (ctx.measureText(`${last}...`).width > maxWidth && last.length > 3) {
      last = last.slice(0, -1);
    }
    if (lines.join(' ').split(/\s+/).length < words.length) {
      lines[maxLines - 1] = `${last}...`;
    }
  }

  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x, y + i * lineHeight);
  }
  return y + lines.length * lineHeight;
}

function drawVectorShield(ctx, x, y, size, accentColor) {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 32;
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(16, 2);
  ctx.lineTo(28, 7);
  ctx.lineTo(28, 16);
  ctx.bezierCurveTo(28, 23.5, 22.8, 28.5, 16, 30.5);
  ctx.bezierCurveTo(9.2, 28.5, 4, 23.5, 4, 16);
  ctx.lineTo(4, 7);
  ctx.closePath();
  ctx.fillStyle = accentColor;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(11, 16.5);
  ctx.lineTo(14.5, 20);
  ctx.lineTo(21.5, 12.5);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawCardShell(ctx, accentColor, subtitleText) {
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, 1200, 630);

  // Subtle top highlight stripe
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 0, 1200, 10);

  // Outer inner panel
  drawRoundedRect(ctx, 36, 34, 1128, 562, 20);
  ctx.fillStyle = '#162033';
  ctx.fill();
  ctx.strokeStyle = '#293548';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header
  drawVectorShield(ctx, 68, 60, 36, accentColor);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `700 24px ${SANS_FONT}`;
  ctx.fillText('SolShield', 116, 84);

  ctx.fillStyle = '#94A3B8';
  ctx.font = `600 18px ${SANS_FONT}`;
  ctx.fillText(subtitleText, 234, 84);

  // CoinGecko badge pill
  drawRoundedRect(ctx, 844, 58, 288, 38, 19);
  ctx.fillStyle = '#1E293B';
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#E2E8F0';
  ctx.font = `600 15px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('Data provided by CoinGecko', 988, 82);
  ctx.textAlign = 'left';
}

function drawFooter(ctx) {
  ctx.strokeStyle = '#263244';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(68, 536);
  ctx.lineTo(1132, 536);
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = `600 15px ${MONO_FONT}`;
  ctx.fillText('solshield-smoky.vercel.app', 68, 568);

  ctx.fillStyle = '#64748B';
  ctx.font = `500 15px ${SANS_FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText('Independent analytical estimate, not financial advice · CoinGecko & GeckoTerminal', 1132, 568);
  ctx.textAlign = 'left';
}

function triggerCanvasPngDownload(canvas, filename) {
  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return dataUrl;
}

/**
 * Renders a 1200x630 token safety share card onto an offscreen canvas without cross-origin taint.
 */
export function renderTokenShareCardCanvas(shield) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');

  const palette =
    shield.verdict === 'SAFE'
      ? { accent: '#10B981', pillBg: '#064E3B', pillText: '#6EE7B7' }
      : shield.verdict === 'CAUTION'
        ? { accent: '#F59E0B', pillBg: '#78350F', pillText: '#FCD34D' }
        : { accent: '#EF4444', pillBg: '#7F1D1D', pillText: '#FCA5A5' };

  drawCardShell(ctx, palette.accent, '· Pre-Swap Token Check');

  // Monogram avatar circle
  const sym = String(shield.symbol || shield.name || 'TOK').toUpperCase();
  ctx.beginPath();
  ctx.arc(98, 160, 30, 0, Math.PI * 2);
  ctx.fillStyle = '#1E293B';
  ctx.fill();
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `700 20px ${MONO_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(sym.slice(0, 3), 98, 167);
  ctx.textAlign = 'left';

  // Token name + mint
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 34px ${SANS_FONT}`;
  const titleStr = `${shield.name || sym} (${shield.symbol || sym})`.slice(0, 34);
  ctx.fillText(titleStr, 146, 154);

  const gtText = shield.gtScore !== null && shield.gtScore !== undefined ? `  ·  GT Score ${Number(shield.gtScore).toFixed(1)}` : '';
  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 17px ${MONO_FONT}`;
  ctx.fillText(`${shortenAddr(shield.mint)}${gtText}`, 146, 184);

  // Verdict badge + score on top right
  drawRoundedRect(ctx, 906, 126, 226, 68, 14);
  ctx.fillStyle = palette.pillBg;
  ctx.fill();
  ctx.fillStyle = palette.pillText;
  ctx.font = `800 22px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(shield.verdict || 'CHECKED', 1019, 155);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `700 18px ${MONO_FONT}`;
  ctx.fillText(`${shield.score ?? '--'} / 100`, 1019, 181);
  ctx.textAlign = 'left';

  // Headline
  ctx.fillStyle = '#E2E8F0';
  ctx.font = `500 21px ${SANS_FONT}`;
  wrapText(ctx, shield.headline || '', 68, 232, 1064, 29, 2);

  // 4 Metric cards
  const impactText = shield.bestPool?.impact ? `${shield.bestPool.impact.impactPct.toFixed(2)}%` : '--';
  const kpis = [
    ['Spot Price', fmtUsdCard(shield.priceUsd, 4)],
    ['Total Liquidity', fmtUsdCard(shield.totalReserveUsd, 0)],
    [`Est. Impact ($${Number(shield.tradeUsd || 500).toLocaleString('en-US')})`, impactText],
    shield.poolSavingsUsd > 0
      ? ['Pool Savings', fmtUsdCard(shield.poolSavingsUsd, 2)]
      : ['Holders on Solana', shield.concentration?.holdersCount ? Number(shield.concentration.holdersCount).toLocaleString('en-US') : '--']
  ];

  const boxW = 250;
  const gap = 21.333;
  kpis.forEach(([label, val], idx) => {
    const bx = 68 + idx * (boxW + gap);
    const by = 312;
    drawRoundedRect(ctx, bx, by, boxW, 102, 12);
    ctx.fillStyle = '#1E293B';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = `600 14px ${SANS_FONT}`;
    ctx.fillText(label, bx + 18, by + 34);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = `700 26px ${MONO_FONT}`;
    ctx.fillText(val, bx + 18, by + 76);
  });

  // 5 Compact Check chips row
  const checks = (shield.checks || []).slice(0, 5);
  const chipW = 200;
  const chipGap = 16;
  const statusStyles = {
    PASS: { bg: '#064E3B', fg: '#6EE7B7', label: 'PASS' },
    WARN: { bg: '#78350F', fg: '#FCD34D', label: 'WARN' },
    FAIL: { bg: '#7F1D1D', fg: '#FCA5A5', label: 'FAIL' },
    UNKNOWN: { bg: '#1E293B', fg: '#CBD5E1', label: 'N/A' }
  };
  const shortTitles = {
    authority: 'Authorities',
    authorities: 'Authorities',
    liquidity: 'Liquidity',
    concentration: 'Holders Top10',
    flow_pressure: 'Order Flow',
    flow: 'Order Flow',
    holder_trend: '7d Holders'
  };

  checks.forEach((chk, idx) => {
    const cx = 68 + idx * (chipW + chipGap);
    const cy = 442;
    const st = statusStyles[chk.status] || statusStyles.UNKNOWN;
    drawRoundedRect(ctx, cx, cy, chipW, 64, 10);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `600 13px ${SANS_FONT}`;
    ctx.fillText(shortTitles[chk.id] || chk.title.slice(0, 14), cx + 14, cy + 25);

    drawRoundedRect(ctx, cx + 14, cy + 34, 68, 22, 6);
    ctx.fillStyle = st.bg;
    ctx.fill();
    ctx.fillStyle = st.fg;
    ctx.font = `700 12px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(st.label, cx + 48, cy + 49);
    ctx.textAlign = 'left';
  });

  drawFooter(ctx);
  return canvas;
}

export function downloadTokenShareCard(shield) {
  const canvas = renderTokenShareCardCanvas(shield);
  const cleanSym = String(shield.symbol || 'token').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'token';
  return triggerCanvasPngDownload(canvas, `solshield-${cleanSym}-shield.png`);
}

/**
 * Renders a 1200x630 wallet slippage receipt share card onto an offscreen canvas.
 */
export function renderWalletShareCardCanvas(receipt) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');

  drawCardShell(ctx, '#3B82F6', '· 1-Minute OHLCV Wallet Slippage Receipt');

  ctx.fillStyle = '#93C5FD';
  ctx.font = `700 15px ${MONO_FONT}`;
  ctx.fillText(`WALLET AUDIT · ${shortenAddr(receipt.address)}`, 68, 138);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 40px ${SANS_FONT}`;
  ctx.fillText(`Adverse slippage: ${fmtUsdCard(receipt.totalSlippageCostUsd, 2)}`, 68, 188);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 19px ${SANS_FONT}`;
  ctx.fillText(
    `${receipt.matchedSwapsCount} of ${receipt.auditedSwapsCount} recent Solana swaps matched to 1-minute pool opening candles.`,
    68,
    224
  );

  const kpis = [
    ['Portfolio Value', fmtUsdCard(receipt.totalValueUsd, 2)],
    ['Realized PnL', fmtUsdCard(receipt.realizedPnlUsd, 2)],
    ['Deeper Pool Today', `${receipt.deeperPoolCount ?? 0} swaps`],
    ['Authority Risks', `${receipt.riskyHoldings?.length ?? 0} holdings`]
  ];
  const boxW = 250;
  const gap = 21.333;
  kpis.forEach(([label, val], idx) => {
    const bx = 68 + idx * (boxW + gap);
    const by = 258;
    drawRoundedRect(ctx, bx, by, boxW, 96, 12);
    ctx.fillStyle = '#1E293B';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = `600 14px ${SANS_FONT}`;
    ctx.fillText(label, bx + 18, by + 32);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = `700 25px ${MONO_FONT}`;
    ctx.fillText(val, bx + 18, by + 72);
  });

  // Up to 3 swap rows
  const swaps = (receipt.swaps || []).slice(0, 3);
  if (swaps.length === 0) {
    drawRoundedRect(ctx, 68, 380, 1064, 124, 12);
    ctx.fillStyle = '#1E293B';
    ctx.fill();
    ctx.fillStyle = '#94A3B8';
    ctx.font = `600 18px ${SANS_FONT}`;
    ctx.fillText('No recent clean Solana swaps found in wallet history.', 94, 448);
  } else {
    swaps.forEach((sw, idx) => {
      const ry = 376 + idx * 48;
      drawRoundedRect(ctx, 68, ry, 1064, 40, 8);
      ctx.fillStyle = '#0F172A';
      ctx.fill();
      ctx.strokeStyle = '#293548';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#E2E8F0';
      ctx.font = `600 15px ${MONO_FONT}`;
      ctx.fillText(`${(sw.pairLabel || shortenAddr(sw.poolAddress)).slice(0, 26)}  (${String(sw.kind || '').toUpperCase()} ${fmtUsdCard(sw.volumeUsd, 0)})`, 86, ry + 25);

      ctx.textAlign = 'right';
      const slipText = sw.matched
        ? `${sw.slippageBps > 0 ? '+' : ''}${sw.slippageBps} bps  |  Cost ${fmtUsdCard(sw.adverseCostUsd, 2)}`
        : 'OHLCV unavailable';
      ctx.fillStyle = sw.matched && sw.slippageBps > 25 ? '#FCA5A5' : '#6EE7B7';
      ctx.fillText(slipText, 1114, ry + 25);
      ctx.textAlign = 'left';
    });
  }

  drawFooter(ctx);
  return canvas;
}

export function downloadWalletShareCard(receipt) {
  const canvas = renderWalletShareCardCanvas(receipt);
  return triggerCanvasPngDownload(canvas, 'solshield-wallet-receipt.png');
}
