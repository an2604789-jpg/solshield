const API_BASE = 'https://solshield-smoky.vercel.app';
const CACHE_TTL_MS = 45_000;
const responseCache = new Map();

function getCached(key) {
  const hit = responseCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return hit.data;
}

function setCached(key, data) {
  if (responseCache.size >= 100) {
    const oldest = responseCache.keys().next().value;
    if (oldest !== undefined) responseCache.delete(oldest);
  }
  responseCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function fetchApiJson(path) {
  const cached = getCached(path);
  if (cached) return cached;

  const res = await fetch(`${API_BASE}${path}`, {
    method: 'GET',
    headers: { accept: 'application/json' }
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body?.message || `SolShield API HTTP ${res.status}`);
  }
  setCached(path, body);
  return body;
}

async function fetchTokenShield(mint, tradeUsd = 500) {
  return fetchApiJson(`/api/shield/token/${encodeURIComponent(mint)}?tradeUsd=${encodeURIComponent(tradeUsd)}`);
}

async function searchTokens(query, limit = 6) {
  return fetchApiJson(`/api/shield/search?q=${encodeURIComponent(query)}&limit=${encodeURIComponent(limit)}`);
}

async function resolveAndShield(mintOrPool, maybePool = false, tradeUsd = 500) {
  let targetMint = mintOrPool;
  if (maybePool) {
    try {
      const searchPayload = await searchTokens(mintOrPool, 3);
      if (searchPayload?.results?.[0]?.mint) {
        targetMint = searchPayload.results[0].mint;
      }
    } catch {
      // Fallback to inspecting extracted address directly
    }
  }
  return fetchTokenShield(targetMint, tradeUsd);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') {
    return false;
  }

  (async () => {
    if (message.type === 'SOLSHIELD_FETCH_TOKEN') {
      return fetchTokenShield(message.mint, message.tradeUsd);
    }
    if (message.type === 'SOLSHIELD_SEARCH') {
      return searchTokens(message.query, message.limit || 6);
    }
    if (message.type === 'SOLSHIELD_RESOLVE_AND_SHIELD') {
      return resolveAndShield(message.mintOrPool, Boolean(message.maybePool), message.tradeUsd);
    }
    throw new Error(`Unsupported message type: ${message.type}`);
  })()
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err) => sendResponse({ ok: false, error: err?.message || 'Request failed' }));

  return true;
});
