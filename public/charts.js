const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text !== null) {
    el.textContent = String(text);
  }
  return el;
}

export function renderHolderTrendSvg(container, holderTrend) {
  container.replaceChildren();
  const points = Array.isArray(holderTrend?.points) ? holderTrend.points : [];
  if (points.length < 2) {
    const empty = document.createElement('p');
    empty.className = 'card-caption';
    empty.textContent = '7-day holder chart data unavailable for this token.';
    container.appendChild(empty);
    return;
  }

  const width = 420;
  const height = 158;
  const padX = 14;
  const padTop = 28;
  const padBottom = 26;

  const counts = points.map((p) => p.count);
  const minVal = Math.min(...counts);
  const maxVal = Math.max(...counts);
  const span = maxVal - minVal || 1;

  const coords = points.map((p, idx) => {
    const x = padX + (idx / (points.length - 1)) * (width - padX * 2);
    const y = padTop + (1 - (p.count - minVal) / span) * (height - padTop - padBottom);
    return { x, y, date: p.date, count: p.count };
  });

  const growing = holderTrend.change7d >= 0;
  const strokeColor = growing ? '#047857' : '#DC2626';
  const fillColor = growing ? 'rgba(4, 120, 87, 0.12)' : 'rgba(220, 38, 38, 0.12)';

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    style: 'display:block;width:100%;height:auto',
    role: 'img',
    'aria-label': `7-day holder count from ${counts[0]} to ${counts[counts.length - 1]}`
  });

  const linePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath = `M ${coords[0].x.toFixed(1)},${height - padBottom} L ${coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' L ')} L ${coords[coords.length - 1].x.toFixed(1)},${height - padBottom} Z`;

  svg.appendChild(svgEl('path', { d: areaPath, fill: fillColor }));
  svg.appendChild(
    svgEl('polyline', {
      points: linePts,
      fill: 'none',
      stroke: strokeColor,
      'stroke-width': '2.5',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    })
  );

  const last = coords[coords.length - 1];
  svg.appendChild(svgEl('circle', { cx: last.x.toFixed(1), cy: last.y.toFixed(1), r: '4', fill: strokeColor }));

  svg.appendChild(
    svgEl('text', { x: padX, y: height - 6, fill: '#64748B', 'font-size': '11', 'font-family': 'JetBrains Mono, monospace' }, points[0].date.slice(0, 10))
  );
  svg.appendChild(
    svgEl(
      'text',
      { x: width - padX, y: height - 6, fill: '#64748B', 'font-size': '11', 'text-anchor': 'end', 'font-family': 'JetBrains Mono, monospace' },
      points[points.length - 1].date.slice(0, 10)
    )
  );
  const pct = Number(holderTrend.changePct ?? 0);
  const compactCount =
    last.count >= 1_000_000 ? `${(last.count / 1_000_000).toFixed(2)}M` :
    last.count >= 10_000 ? `${(last.count / 1_000).toFixed(1)}K` :
    last.count.toLocaleString();
  svg.appendChild(
    svgEl(
      'text',
      { x: width - padX, y: 12, fill: strokeColor, 'font-size': '11', 'font-weight': '600', 'text-anchor': 'end', 'font-family': 'JetBrains Mono, ui-monospace, monospace' },
      `${pct > 0 ? '+' : ''}${pct}% (${compactCount})`
    )
  );

  container.appendChild(svg);
}

export function renderDistributionSvg(container, distribution) {
  container.replaceChildren();
  if (!distribution) {
    const empty = document.createElement('p');
    empty.className = 'card-caption';
    empty.textContent = 'Holder distribution breakdown unavailable.';
    container.appendChild(empty);
    return;
  }

  const slices = [
    { label: 'Top 10', pct: Number(distribution.top_10 || 0), color: '#1D4ED8' },
    { label: '11-20', pct: Number(distribution['11_20'] || 0), color: '#60A5FA' },
    { label: '21-40', pct: Number(distribution['21_40'] || 0), color: '#93C5FD' },
    { label: 'Rest', pct: Number(distribution.rest || 0), color: '#CBD5E1' }
  ].filter((s) => Number.isFinite(s.pct) && s.pct > 0);

  if (slices.length === 0) return;

  const width = 420;
  const height = 46;
  const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', height: '46', role: 'img', 'aria-label': 'Supply distribution bar' });

  let cursor = 0;
  const total = slices.reduce((acc, s) => acc + s.pct, 0) || 100;
  for (const s of slices) {
    const segW = (s.pct / total) * width;
    svg.appendChild(svgEl('rect', { x: cursor.toFixed(1), y: 2, width: Math.max(1, segW - 1.5).toFixed(1), height: 14, rx: 3, fill: s.color }));
    cursor += segW;
  }

  let legendX = 0;
  for (const s of slices) {
    svg.appendChild(svgEl('circle', { cx: legendX + 5, cy: 34, r: 4, fill: s.color }));
    svg.appendChild(
      svgEl('text', { x: legendX + 13, y: 38, fill: '#475569', 'font-size': '11', 'font-family': 'Plus Jakarta Sans, sans-serif' }, `${s.label}: ${s.pct.toFixed(1)}%`)
    );
    legendX += 104;
  }

  container.appendChild(svg);
}
