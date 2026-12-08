import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_BASE_URL = 'https://pro-api.coingecko.com/api/v3';

export class CoinGeckoError extends Error {
  constructor(message, { statusCode = 502, code = 'COINGECKO_ERROR', upstreamStatus = null } = {}) {
    super(message);
    this.name = 'CoinGeckoError';
    this.statusCode = statusCode;
    this.code = code;
    this.upstreamStatus = upstreamStatus;
  }
}

/**
 * Loads KEY=VALUE pairs from a .env file into targetEnv without overriding existing variables.
 */
export function loadEnvFile(envPath = path.resolve(process.cwd(), '.env'), targetEnv = process.env) {
  if (!fs.existsSync(envPath)) {
    return targetEnv;
  }
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    if (targetEnv[key] === undefined || targetEnv[key] === '') {
      targetEnv[key] = val;
    }
  }
  return targetEnv;
}

function createSemaphore(limit) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= limit || queue.length === 0) return;
    active += 1;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve()
      .then(fn)
      .then(resolve, reject)
      .finally(() => {
        active -= 1;
        next();
      });
  };
  return (fn) =>
    new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      next();
    });
}

function readSnapshotStore(snapshotsPath) {
  try {
    if (!snapshotsPath || !fs.existsSync(snapshotsPath)) {
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(snapshotsPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !parsed.responses) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Creates a TTL-cached CoinGecko Pro/Analyst API client with bounded concurrency
 * and verified offline snapshot fallback when no API key is configured.
 */
export function createCoinGeckoClient({
  apiKey = '',
  baseUrl = DEFAULT_BASE_URL,
  snapshotsPath = path.resolve(process.cwd(), 'data/snapshots.json'),
  fetchImpl = globalThis.fetch,
  cacheTtlMs = 60_000,
  ohlcvCacheTtlMs = 300_000,
  timeoutMs = 8_000,
  maxConcurrent = 4,
  maxCacheEntries = 500
} = {}) {
  const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cache = new Map();
  const inFlight = new Map();
  const runLimited = createSemaphore(Math.max(1, maxConcurrent));
  let snapshotStore = readSnapshotStore(snapshotsPath);

  const getCacheTtl = (reqPath) => (reqPath.includes('/ohlcv/') ? ohlcvCacheTtlMs : cacheTtlMs);

  const setCache = (key, data, ttlMs) => {
    if (cache.size >= maxCacheEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(key, { data, expiresAt: Date.now() + ttlMs });
  };

  const getCached = (key) => {
    const entry = cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      cache.delete(key);
      return null;
    }
    return entry.data;
  };

  const findSnapshot = (reqPath) => {
    if (!snapshotStore) {
      snapshotStore = readSnapshotStore(snapshotsPath);
    }
    if (!snapshotStore?.responses) return null;
    if (snapshotStore.responses[reqPath] !== undefined) {
      return {
        data: snapshotStore.responses[reqPath],
        capturedAt: snapshotStore.capturedAt || null
      };
    }
    return null;
  };

  async function fetchJson(reqPath, { bypassCache = false } = {}) {
    const normalizedPath = reqPath.startsWith('/') ? reqPath : `/${reqPath}`;

    if (!cleanKey) {
      const snap = findSnapshot(normalizedPath);
      if (snap) {
        return { data: snap.data, source: 'snapshot', capturedAt: snap.capturedAt };
      }
      throw new CoinGeckoError(
        'COINGECKO_API_KEY is not configured and no verified snapshot covers this address.',
        { statusCode: 503, code: 'API_KEY_REQUIRED' }
      );
    }

    if (!bypassCache) {
      const hit = getCached(normalizedPath);
      if (hit !== null) {
        return { data: hit, source: 'cache', capturedAt: null };
      }
    }

    if (inFlight.has(normalizedPath)) {
      return inFlight.get(normalizedPath);
    }

    const promise = runLimited(async () => {
      let res;
      try {
        res = await fetchImpl(`${cleanBase}${normalizedPath}`, {
          method: 'GET',
          headers: {
            accept: 'application/json',
            'x-cg-pro-api-key': cleanKey
          },
          signal: AbortSignal.timeout(timeoutMs)
        });
      } catch (err) {
        throw new CoinGeckoError(`Upstream request failed: ${err?.message || 'network timeout'}`, {
          statusCode: 504,
          code: 'UPSTREAM_TIMEOUT'
        });
      }

      if (!res.ok) {
        let detail = '';
        try {
          const text = await res.text();
          detail = text.slice(0, 180);
        } catch {
          detail = '';
        }
        const messageByStatus = {
          401: 'CoinGecko API key is invalid or unauthorized (Pro Analyst+ key required).',
          403: 'CoinGecko Analyst+ tier required for this on-chain endpoint.',
          404: 'Address or pool was not found on CoinGecko Onchain API.',
          429: 'CoinGecko API rate limit reached; retry in a moment.'
        };
        throw new CoinGeckoError(
          messageByStatus[res.status] || `CoinGecko upstream HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
          {
            statusCode: res.status === 404 ? 404 : res.status === 429 ? 429 : res.status === 401 || res.status === 403 ? res.status : 502,
            code: `UPSTREAM_${res.status}`,
            upstreamStatus: res.status
          }
        );
      }

      const data = await res.json();
      setCache(normalizedPath, data, getCacheTtl(normalizedPath));
      return { data, source: 'live', capturedAt: null };
    }).finally(() => {
      inFlight.delete(normalizedPath);
    });

    inFlight.set(normalizedPath, promise);
    return promise;
  }

  async function fetchMany(paths) {
    return Promise.allSettled(paths.map((p) => fetchJson(p)));
  }

  return {
    hasApiKey: Boolean(cleanKey),
    hasSnapshots: Boolean(snapshotStore && Object.keys(snapshotStore.responses || {}).length > 0),
    getSnapshotMeta: () => ({
      capturedAt: snapshotStore?.capturedAt || null,
      presets: snapshotStore?.presets || null,
      count: Object.keys(snapshotStore?.responses || {}).length
    }),
    fetchJson,
    fetchMany,
    clearCache: () => cache.clear(),
    stats: () => ({ cacheEntries: cache.size, inFlight: inFlight.size })
  };
}
