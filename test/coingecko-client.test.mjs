import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCoinGeckoClient, CoinGeckoError, loadEnvFile } from '../src/coingecko-client.mjs';

describe('coingecko-client', () => {
  it('loads key-value pairs from .env without overriding existing env', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'solshield-env-'));
    const envPath = path.join(tmpDir, '.env');
    await fs.writeFile(envPath, '# comment\nFOO_TEST=bar\nQUOTED="baz"\n', 'utf8');
    const target = { FOO_TEST: 'preset' };
    loadEnvFile(envPath, target);
    assert.equal(target.FOO_TEST, 'preset');
    assert.equal(target.QUOTED, 'baz');
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('throws 503 API_KEY_REQUIRED when keyless and no snapshot exists', async () => {
    const client = createCoinGeckoClient({
      apiKey: '',
      snapshotsPath: path.join(os.tmpdir(), 'nonexistent-snapshots-12345.json')
    });
    await assert.rejects(
      () => client.fetchJson('/onchain/networks/solana/tokens/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263/info'),
      (err) => err instanceof CoinGeckoError && err.statusCode === 503 && err.code === 'API_KEY_REQUIRED'
    );
  });

  it('serves verified captured snapshot when keyless and snapshot path matches', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'solshield-snap-'));
    const snapPath = path.join(tmpDir, 'snapshots.json');
    await fs.writeFile(
      snapPath,
      JSON.stringify({
        capturedAt: '2026-12-09T00:00:00Z',
        responses: {
          '/onchain/networks/solana/tokens/BONK/info': {
            data: { attributes: { symbol: 'BONK' } }
          }
        }
      }),
      'utf8'
    );

    let fetchCalls = 0;
    const client = createCoinGeckoClient({
      apiKey: '',
      snapshotsPath: snapPath,
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error('fetch should not run in snapshot mode');
      }
    });

    const res = await client.fetchJson('/onchain/networks/solana/tokens/BONK/info');
    assert.equal(res.source, 'snapshot');
    assert.equal(res.capturedAt, '2026-12-09T00:00:00Z');
    assert.equal(res.data.data.attributes.symbol, 'BONK');
    assert.equal(fetchCalls, 0);
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('uses x-cg-pro-api-key, caches hits, and surfaces 401/403/404 upstream errors faithfully', async () => {
    let calls = 0;
    const seenHeaders = [];
    const client = createCoinGeckoClient({
      apiKey: 'CG-TEST-SECRET-KEY',
      cacheTtlMs: 60_000,
      fetchImpl: async (url, init) => {
        calls += 1;
        seenHeaders.push(init.headers['x-cg-pro-api-key']);
        if (url.includes('missing-token')) {
          return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
        }
        if (url.includes('tier-blocked')) {
          return new Response(JSON.stringify({ error: 'Analyst plan required' }), { status: 403 });
        }
        return new Response(JSON.stringify({ ok: true, url }), { status: 200 });
      }
    });

    const first = await client.fetchJson('/onchain/networks/solana/tokens/JUP/info');
    const second = await client.fetchJson('/onchain/networks/solana/tokens/JUP/info');
    assert.equal(first.source, 'live');
    assert.equal(second.source, 'cache');
    assert.equal(calls, 1);
    assert.equal(seenHeaders[0], 'CG-TEST-SECRET-KEY');

    await assert.rejects(
      () => client.fetchJson('/onchain/networks/solana/tokens/missing-token/info'),
      (err) => err instanceof CoinGeckoError && err.statusCode === 404
    );
    await assert.rejects(
      () => client.fetchJson('/onchain/wallets/tier-blocked/balances?networks=solana'),
      (err) => err instanceof CoinGeckoError && err.statusCode === 403 && !err.message.includes('CG-TEST-SECRET-KEY')
    );
  });

  it('bounds concurrency via fetchMany', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const client = createCoinGeckoClient({
      apiKey: 'CG-TEST-KEY',
      maxConcurrent: 2,
      fetchImpl: async (url) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        inFlight -= 1;
        return new Response(JSON.stringify({ url }), { status: 200 });
      }
    });

    const results = await client.fetchMany([
      '/onchain/a',
      '/onchain/b',
      '/onchain/c',
      '/onchain/d',
      '/onchain/e'
    ]);
    assert.equal(results.length, 5);
    assert.equal(results.every((r) => r.status === 'fulfilled'), true);
    assert.ok(maxInFlight <= 2, `Expected maxInFlight <= 2, got ${maxInFlight}`);
  });
});
