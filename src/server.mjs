import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACTION_HEADERS,
  buildActionsManifest,
  buildShieldActionMetadata,
  buildShieldMemoTransaction
} from './actions/blink.mjs';
import { createCoinGeckoClient, loadEnvFile } from './coingecko-client.mjs';
import { createShieldService } from './service/shield-service.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DEFAULT_SNAPSHOTS_PATH = path.join(ROOT_DIR, 'data', 'snapshots.json');
const STATIC_FILES = {
  '/': path.join(ROOT_DIR, 'public', 'index.html'),
  '/index.html': path.join(ROOT_DIR, 'public', 'index.html'),
  '/styles.css': path.join(ROOT_DIR, 'public', 'styles.css'),
  '/app.js': path.join(ROOT_DIR, 'public', 'app.js'),
  '/charts.js': path.join(ROOT_DIR, 'public', 'charts.js'),
  '/blink.js': path.join(ROOT_DIR, 'public', 'blink.js'),
  '/share-card.js': path.join(ROOT_DIR, 'public', 'share-card.js'),
  '/assets/shield-icon.svg': path.join(ROOT_DIR, 'public', 'assets', 'shield-icon.svg'),
  '/assets/shield-icon.png': path.join(ROOT_DIR, 'public', 'assets', 'shield-icon.png')
};
const API_CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': 'Content-Type'
};
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    ...extraHeaders
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 65_536) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body;
    }
    const text = Buffer.isBuffer(req.body) ? req.body.toString('utf8').trim() : String(req.body).trim();
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      throw Object.assign(new Error('Malformed JSON request body'), {
        statusCode: 400,
        code: 'INVALID_JSON'
      });
    }
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw Object.assign(new Error('Request payload exceeds 64KB limit'), {
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE'
      });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('Malformed JSON request body'), {
      statusCode: 400,
      code: 'INVALID_JSON'
    });
  }
}

function deriveBaseUrl(req, configuredBaseUrl) {
  if (configuredBaseUrl) {
    return configuredBaseUrl.replace(/\/+$/, '');
  }
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function handleError(res, err, extraHeaders = {}) {
  const statusCode = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
  const code = err?.code || 'INTERNAL_ERROR';
  sendJson(
    res,
    statusCode,
    {
      error: code,
      message: err?.message || 'Unexpected server error',
      ...(code === 'API_KEY_REQUIRED'
        ? {
            setupHint:
              'Claim a Long Tail CoinGecko Analyst API key and set COINGECKO_API_KEY in .env (or run npm run capture).'
          }
        : {})
    },
    extraHeaders
  );
}

async function serveStaticFile(res, publicDir, pathname) {
  const usingDefaultPublic = path.resolve(publicDir) === DEFAULT_PUBLIC_DIR;
  let resolved;
  if (usingDefaultPublic && STATIC_FILES[pathname]) {
    resolved = STATIC_FILES[pathname];
  } else {
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    resolved = path.resolve(publicDir, relative);
    if (!resolved.startsWith(publicDir + path.sep) && resolved !== path.join(publicDir, 'index.html')) {
      sendJson(res, 403, { error: 'FORBIDDEN' });
      return;
    }
  }
  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) {
      sendJson(res, 404, { error: 'NOT_FOUND' });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const content = await fs.readFile(resolved);
    res.writeHead(200, {
      'content-type': MIME_TYPES[ext] || 'application/octet-stream',
      'content-length': content.length,
      'cache-control': 'no-cache'
    });
    res.end(content);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      sendJson(res, 404, { error: 'NOT_FOUND', message: 'Static asset not found' });
      return;
    }
    handleError(res, err);
  }
}

export function createApp({
  env,
  fetchImpl = globalThis.fetch,
  rpcFetchImpl = globalThis.fetch,
  publicDir = DEFAULT_PUBLIC_DIR,
  snapshotsPath = DEFAULT_SNAPSHOTS_PATH
} = {}) {
  const runtimeEnv = env ?? loadEnvFile(path.join(ROOT_DIR, '.env'), { ...process.env });
  const rpcUrl = runtimeEnv.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const configuredBaseUrl = runtimeEnv.PUBLIC_BASE_URL || '';

  const cgClient = createCoinGeckoClient({
    apiKey: runtimeEnv.COINGECKO_API_KEY || '',
    snapshotsPath,
    fetchImpl
  });

  const service = createShieldService({
    cgClient,
    rpcUrl,
    rpcFetchImpl
  });

  const shieldCacheHeaders = {
    ...API_CORS_HEADERS,
    'cache-control': 'public, s-maxage=30, stale-while-revalidate=60'
  };

  return async function app(req, res) {
    const url = new URL(req.url || '/', deriveBaseUrl(req, configuredBaseUrl));
    const { searchParams } = url;
    const forwardedPath = searchParams.get('__path');
    if (forwardedPath !== null) {
      searchParams.delete('__path');
    }
    const pathname = forwardedPath
      ? (forwardedPath.startsWith('/') ? forwardedPath : `/${forwardedPath}`)
      : url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (pathname === '/actions.json' || pathname.startsWith('/api/actions/')) {
      if (method === 'OPTIONS') {
        res.writeHead(204, ACTION_HEADERS);
        res.end();
        return;
      }
    }

    if (pathname === '/api/health' || pathname.startsWith('/api/shield/')) {
      if (method === 'OPTIONS') {
        res.writeHead(204, API_CORS_HEADERS);
        res.end();
        return;
      }
    }

    try {
      if (method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, { ok: true, ...service.status() }, API_CORS_HEADERS);
        return;
      }

      if (method === 'GET' && pathname.startsWith('/api/shield/resolve/')) {
        const rawAddr = decodeURIComponent(pathname.slice('/api/shield/resolve/'.length));
        const mode = searchParams.get('mode') || 'auto';
        const resolved = await service.resolveAddress(rawAddr, { mode });
        sendJson(res, 200, resolved, API_CORS_HEADERS);
        return;
      }

      if (method === 'GET' && pathname === '/api/shield/search') {
        const q = searchParams.get('q') || '';
        const limit = searchParams.get('limit') || '6';
        const results = await service.searchTokens(q, { limit });
        sendJson(res, 200, results, shieldCacheHeaders);
        return;
      }

      if (method === 'GET' && pathname.startsWith('/api/shield/token/')) {
        const rawMint = decodeURIComponent(pathname.slice('/api/shield/token/'.length));
        const tradeUsd = searchParams.get('tradeUsd') || '500';
        const shield = await service.getTokenShield(rawMint, { tradeUsd });
        sendJson(res, 200, shield, shieldCacheHeaders);
        return;
      }

      if (method === 'GET' && pathname.startsWith('/api/shield/wallet/')) {
        const rawWallet = decodeURIComponent(pathname.slice('/api/shield/wallet/'.length));
        const receipt = await service.getWalletReceipt(rawWallet);
        sendJson(res, 200, receipt, shieldCacheHeaders);
        return;
      }

      if (method === 'GET' && pathname === '/actions.json') {
        sendJson(res, 200, buildActionsManifest(), ACTION_HEADERS);
        return;
      }

      if (pathname === '/api/actions/shield' && (method === 'GET' || method === 'POST')) {
        const mint = searchParams.get('mint') || 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
        const tradeUsd = searchParams.get('tradeUsd') || '500';
        const shield = await service.getTokenShield(mint, { tradeUsd });

        if (method === 'GET') {
          const meta = buildShieldActionMetadata({
            mint: shield.mint,
            tradeUsd: shield.tradeUsd,
            shield,
            baseUrl: deriveBaseUrl(req, configuredBaseUrl)
          });
          sendJson(res, 200, meta, ACTION_HEADERS);
          return;
        }

        const body = await readJsonBody(req);
        const txPayload = await buildShieldMemoTransaction({
          account: body?.account,
          mint: shield.mint,
          tradeUsd: shield.tradeUsd,
          shield,
          rpcUrl,
          fetchImpl: rpcFetchImpl
        });
        sendJson(res, 200, txPayload, ACTION_HEADERS);
        return;
      }

      if (method === 'GET') {
        await serveStaticFile(res, path.resolve(publicDir), pathname);
        return;
      }

      sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
    } catch (err) {
      const extraHeaders = pathname.startsWith('/api/actions/')
        ? ACTION_HEADERS
        : pathname === '/api/health' || pathname.startsWith('/api/shield/')
          ? API_CORS_HEADERS
          : {};
      handleError(res, err, extraHeaders);
    }
  };
}

let defaultApp = null;

export default async function handler(req, res) {
  try {
    if (!defaultApp) {
      defaultApp = createApp();
    }
    await defaultApp(req, res);
  } catch (err) {
    console.error('SolShield unhandled handler error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, {
        error: 'HANDLER_FAILED',
        message: err?.message || 'Unhandled server error'
      });
    }
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  const env = loadEnvFile(path.join(ROOT_DIR, '.env'), { ...process.env });
  const port = Number(env.PORT) || 3000;
  const app = createApp({ env });
  const server = http.createServer(app);
  server.listen(port, () => {
    const mode = env.COINGECKO_API_KEY ? 'live' : 'setup_required/snapshot';
    console.log(`SolShield listening on http://localhost:${port} (mode=${mode})`);
  });
}
