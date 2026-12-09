import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Transaction } from '@solana/web3.js';
import defaultHandler, { createApp } from '../src/server.mjs';

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const WALLET = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
const WSOL = 'So11111111111111111111111111111111111111112';
const POOL = 'PoolOne1111111111111111111111111111111111111';
const BLOCKHASH = '4vJ9JU1bJJE96FWSJKvHsmxeFADCg4gpZQff4P3bkLKi';

function makeMockCoinGeckoFetch() {
  const epoch = 1765188000;
  return async (url) => {
    if (url.includes(`/tokens/${MINT}/info`)) {
      return new Response(
        JSON.stringify({
          data: {
            attributes: {
              address: MINT,
              name: 'Bonk',
              symbol: 'BONK',
              decimals: 5,
              gt_score: 88,
              gt_score_details: { pool: 90, transaction: 90, creation: 90, info: 85, holders: 85 },
              gt_verified: true,
              mint_authority: 'no',
              freeze_authority: 'no',
              developer_holding_percentage: '0.1',
              holders: { count: 500000, distribution_percentage: { top_10: 19, '11_20': 8, '21_40': 10, rest: 63 } }
            }
          }
        }),
        { status: 200 }
      );
    }
    if (url.includes(`/tokens/${MINT}?include=top_pools`)) {
      return new Response(
        JSON.stringify({
          data: { attributes: { price_usd: '0.00003', fdv_usd: '2500000000', total_reserve_in_usd: '3000000', volume_usd: { h24: '25000000' } } },
          included: [
            {
              id: 'p1',
              type: 'pool',
              attributes: {
                address: POOL,
                name: 'BONK / SOL',
                pool_created_at: '2023-01-01T00:00:00Z',
                reserve_in_usd: '1500000',
                volume_usd: { h24: '12000000' },
                transactions: { h24: { buys: 1000, sells: 900 } }
              },
              relationships: { dex: { data: { id: 'raydium' } } }
            }
          ]
        }),
        { status: 200 }
      );
    }
    if (url.includes(`/tokens/${MINT}/top_holders`)) {
      return new Response(JSON.stringify({ data: { attributes: { holders: [{ rank: 1, address: 'H1', percentage: '5', value: '500000' }] } } }), { status: 200 });
    }
    if (url.includes(`/tokens/${MINT}/holders_chart`)) {
      return new Response(JSON.stringify({ data: { attributes: { token_holders_list: [['2026-12-01', 490000], ['2026-12-08', 500000]] } } }), { status: 200 });
    }
    if (url.includes(`/tokens/${MINT}/trades`)) {
      return new Response(JSON.stringify({ data: [{ id: '1', type: 'trade', attributes: { kind: 'buy', volume_in_usd: '800', is_anomalous: false, block_timestamp: '2026-12-08T10:00:00Z' } }] }), { status: 200 });
    }
    if (url.includes(`/wallets/${WALLET}/balances`)) {
      return new Response(
        JSON.stringify({
          data: {
            attributes: {
              total_value_usd: '1200',
              total_holdings: 1,
              balances: [{ address: MINT, symbol: 'BONK', name: 'Bonk', value_usd: '1200', price_usd: '0.00003', total_reserve_in_usd: '1500000' }]
            }
          }
        }),
        { status: 200 }
      );
    }
    if (url.includes(`/wallets/${WALLET}/pnl`)) {
      return new Response(JSON.stringify({ data: { attributes: { total_realized_pnl_usd: '50', total_unrealized_pnl_usd: '100', token_stats: [] } } }), { status: 200 });
    }
    if (url.includes(`/wallets/${WALLET}/trades`)) {
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 'wt1',
              type: 'trade',
              attributes: {
                pool_address: POOL,
                pool_dex: 'raydium',
                tx_hash: 'sig-http-1',
                kind: 'buy',
                from_token_address: WSOL,
                to_token_address: MINT,
                price_to_in_usd: '0.0000306',
                price_from_in_usd: '150',
                volume_in_usd: '1000',
                block_timestamp: new Date((epoch + 10) * 1000).toISOString(),
                is_anomalous: false
              }
            }
          ]
        }),
        { status: 200 }
      );
    }
    if (url.includes(`/pools/${POOL}/ohlcv/minute`)) {
      return new Response(
        JSON.stringify({
          meta: { base: { address: MINT, symbol: 'BONK' }, quote: { address: WSOL, symbol: 'SOL' } },
          data: { attributes: { ohlcv_list: [[epoch, 0.00003, 0.000031, 0.000029, 0.0000305, 50000]] } }
        }),
        { status: 200 }
      );
    }
    if (url.includes('/onchain/search/pools')) {
      const FAKE_MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 'solana_wsol_pool',
              type: 'pool',
              attributes: {
                address: 'WSOLPool111111111111111111111111111111111111',
                name: 'SOL / USDC',
                base_token_price_usd: '60.0',
                reserve_in_usd: '99999999',
                volume_usd: { h24: '50000000' }
              },
              relationships: {
                base_token: { data: { id: `solana_${WSOL}`, type: 'token' } },
                dex: { data: { id: 'raydium', type: 'dex' } }
              }
            },
            {
              id: 'solana_low_pool',
              type: 'pool',
              attributes: {
                address: 'LowPool1111111111111111111111111111111111111',
                name: 'BONK / SOL',
                base_token_price_usd: '0.0001',
                reserve_in_usd: '250000000',
                volume_usd: { h24: '25' }
              },
              relationships: {
                base_token: { data: { id: `solana_${FAKE_MINT}`, type: 'token' } },
                dex: { data: { id: 'orca', type: 'dex' } }
              }
            },
            {
              id: 'solana_bonk_pool',
              type: 'pool',
              attributes: {
                address: POOL,
                name: 'Bonk / SOL',
                base_token_price_usd: '0.00003',
                reserve_in_usd: '1500000',
                volume_usd: { h24: '12000000' }
              },
              relationships: {
                base_token: { data: { id: `solana_${MINT}`, type: 'token' } },
                dex: { data: { id: 'raydium', type: 'dex' } }
              }
            }
          ],
          included: [
            {
              id: `solana_${WSOL}`,
              type: 'token',
              attributes: { address: WSOL, name: 'Wrapped SOL', symbol: 'SOL', coingecko_coin_id: 'wrapped-solana' }
            },
            {
              id: `solana_${FAKE_MINT}`,
              type: 'token',
              attributes: { address: FAKE_MINT, name: 'Spoof Bonk', symbol: 'BONK', coingecko_coin_id: null }
            },
            {
              id: `solana_${MINT}`,
              type: 'token',
              attributes: { address: MINT, name: 'Bonk', symbol: 'BONK', coingecko_coin_id: 'bonk' }
            }
          ]
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
  };
}

function makeMockRpcFetch() {
  return async (_url, init) => {
    const body = JSON.parse(init.body);
    if (body.method === 'getLatestBlockhash') {
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { value: { blockhash: BLOCKHASH, lastValidBlockHeight: 10 } } }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { value: null } }), { status: 200 });
  };
}

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

describe('HTTP API integration tests', () => {
  it('handles keyless mode cleanly with 503 API_KEY_REQUIRED and health setup_required', async () => {
    const app = createApp({
      env: { SOLANA_RPC_URL: 'https://rpc.example' },
      snapshotsPath: path.join(os.tmpdir(), 'missing-snap-xyz.json'),
      rpcFetchImpl: makeMockRpcFetch()
    });
    await withServer(app, async (baseUrl) => {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const health = await healthRes.json();
      assert.equal(health.ok, true);
      assert.equal(health.mode, 'setup_required');

      const tokenRes = await fetch(`${baseUrl}/api/shield/token/${MINT}?tradeUsd=500`);
      assert.equal(tokenRes.status, 503);
      const errBody = await tokenRes.json();
      assert.equal(errBody.error, 'API_KEY_REQUIRED');

      const badRes = await fetch(`${baseUrl}/api/shield/token/not-a-valid-mint`);
      assert.equal(badRes.status, 400);
    });
  });

  it('serves token shield, wallet receipt, actions.json, CORS OPTIONS, and Blink Memo TX with live mock fetcher', async () => {
    const app = createApp({
      env: { COINGECKO_API_KEY: 'CG-MOCK-KEY', SOLANA_RPC_URL: 'https://rpc.example' },
      snapshotsPath: path.join(os.tmpdir(), 'missing-snap-xyz.json'),
      fetchImpl: makeMockCoinGeckoFetch(),
      rpcFetchImpl: makeMockRpcFetch()
    });

    await withServer(app, async (baseUrl) => {
      const tokenRes = await fetch(`${baseUrl}/api/shield/token/${MINT}?tradeUsd=500`);
      assert.equal(tokenRes.status, 200);
      assert.ok(tokenRes.headers.get('cache-control').includes('s-maxage=30'));
      const tokenJson = await tokenRes.json();
      assert.equal(tokenJson.symbol, 'BONK');
      assert.equal(tokenJson.verdict, 'SAFE');

      const walletRes = await fetch(`${baseUrl}/api/shield/wallet/${WALLET}`);
      assert.equal(walletRes.status, 200);
      const walletJson = await walletRes.json();
      assert.equal(walletJson.comparisonBasis, 'current_top_pools');
      assert.equal(walletJson.totalSlippageCostUsd, 20);

      const manifestRes = await fetch(`${baseUrl}/actions.json`);
      assert.equal(manifestRes.status, 200);
      assert.equal(manifestRes.headers.get('access-control-allow-origin'), '*');
      const manifest = await manifestRes.json();
      assert.equal(manifest.rules[0].apiPath, '/api/actions/shield');

      const optRes = await fetch(`${baseUrl}/api/actions/shield`, { method: 'OPTIONS' });
      assert.equal(optRes.status, 204);
      assert.equal(optRes.headers.get('x-action-version'), '2.2');
      assert.ok(optRes.headers.get('x-blockchain-ids').includes('solana:'));

      const getActionRes = await fetch(`${baseUrl}/api/actions/shield?mint=${MINT}&tradeUsd=500`);
      assert.equal(getActionRes.status, 200);
      const actionMeta = await getActionRes.json();
      assert.equal(actionMeta.type, 'action');
      assert.ok(actionMeta.icon.startsWith(baseUrl));

      const postActionRes = await fetch(`${baseUrl}/api/actions/shield?mint=${MINT}&tradeUsd=500`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ account: WALLET })
      });
      assert.equal(postActionRes.status, 200);
      const txPayload = await postActionRes.json();
      const tx = Transaction.from(Buffer.from(txPayload.transaction, 'base64'));
      assert.equal(tx.feePayer.toBase58(), WALLET);

      const htmlRes = await fetch(`${baseUrl}/`);
      assert.equal(htmlRes.status, 200);
      assert.ok((await htmlRes.text()).includes('Data provided by CoinGecko'));

      const pngRes = await fetch(`${baseUrl}/assets/shield-icon.png`);
      assert.equal(pngRes.status, 200);
      assert.equal(pngRes.headers.get('content-type'), 'image/png');

      const badBlinkPost = await fetch(`${baseUrl}/api/actions/shield?mint=${MINT}&tradeUsd=500`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ account: 'not-a-pubkey' })
      });
      assert.equal(badBlinkPost.status, 400);

      const appJsRes = await fetch(`${baseUrl}/app.js`);
      assert.equal(appJsRes.status, 200);
      assert.ok(appJsRes.headers.get('content-type').includes('javascript'));

      const shareCardRes = await fetch(`${baseUrl}/share-card.js`);
      assert.equal(shareCardRes.status, 200);
      assert.ok(shareCardRes.headers.get('content-type').includes('javascript'));

      const searchRes = await fetch(`${baseUrl}/api/shield/search?q=BONK`);
      assert.equal(searchRes.status, 200);
      assert.equal(searchRes.headers.get('access-control-allow-origin'), '*');
      const searchJson = await searchRes.json();
      assert.equal(searchJson.query, 'BONK');
      assert.ok(Array.isArray(searchJson.results));
      assert.equal(searchJson.results[0].mint, MINT);
      assert.equal(searchJson.results[0].symbol, 'BONK');
      assert.ok(searchJson.results.every((r) => r.mint !== WSOL));

      const badSearchRes = await fetch(`${baseUrl}/api/shield/search?q=a`);
      assert.equal(badSearchRes.status, 400);
      assert.equal(badSearchRes.headers.get('access-control-allow-origin'), '*');

      const optShieldRes = await fetch(`${baseUrl}/api/shield/token/${MINT}`, { method: 'OPTIONS' });
      assert.equal(optShieldRes.status, 204);
      assert.equal(optShieldRes.headers.get('access-control-allow-origin'), '*');

      // Verify Vercel rewrite __path forwarding works identically
      const rewrittenHealth = await fetch(`${baseUrl}/api/index.mjs?__path=/api/health`);
      assert.equal(rewrittenHealth.status, 200);
      assert.equal((await rewrittenHealth.json()).ok, true);

      const rewrittenAction = await fetch(`${baseUrl}/api/index.mjs?__path=/api/actions/shield&mint=${MINT}&tradeUsd=500`);
      assert.equal(rewrittenAction.status, 200);
      assert.equal((await rewrittenAction.json()).type, 'action');
    });

    await withServer(defaultHandler, async (baseUrl) => {
      const homeRes = await fetch(`${baseUrl}/`);
      assert.equal(homeRes.status, 200);
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const manifestRes = await fetch(`${baseUrl}/actions.json`);
      assert.equal(manifestRes.status, 200);
    });
  });
});
