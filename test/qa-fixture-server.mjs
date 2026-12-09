/**
 * Test-only browser QA server using schema-accurate mock CoinGecko & Solana RPC responses.
 * NEVER imported by src/shield-app.mjs or npm start.
 */
import http from 'node:http';
import { createApp } from '../src/shield-app.mjs';

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm';
const WSOL = 'So11111111111111111111111111111111111111112';
const SOL_NATIVE = '11111111111111111111111111111111';
const WALLET = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';

const POOL_BONK_RAY = '8QaXeHBrShJTdtN1rWCccBxpSVvKksQ2PCu5nufb2zbk';
const POOL_BONK_ORCA = '5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuxaN';
const POOL_JUP_RAY = 'C1MgLjobc48nN9rX4R25bH2uT1E7P3R3y5z2F1t9H7wK';
const POOL_JUP_TINY = 'D4KjR5oX1nU8wV6yS2Z3kQ9eG7jM1xW4C8bP2rN6tH9E';

const BLOCKHASH = '4vJ9JU1bJJE96FWSJKvHsmxeFADCg4gpZQff4P3bkLKi';
const BASE_EPOCH = Math.floor(Date.now() / 1000) - 900;

function qaCoinGeckoFetch(url) {
  if (url.includes(`/tokens/${BONK}/info`)) {
    return new Response(
      JSON.stringify({
        data: {
          attributes: {
            address: BONK,
            name: 'Bonk',
            symbol: 'BONK',
            decimals: 5,
            coingecko_coin_id: 'bonk',
            gt_score: 89.4,
            gt_verified: true,
            mint_authority: 'no',
            freeze_authority: 'no',
            developer_holding_percentage: '0.15',
            holders: {
              count: 914250,
              distribution_percentage: { top_10: 17.8, '11_20': 6.9, '21_40': 8.4, rest: 66.9 }
            }
          }
        }
      }),
      { status: 200 }
    );
  }
  if (url.includes(`/tokens/${BONK}?include=top_pools`)) {
    return new Response(
      JSON.stringify({
        data: {
          attributes: {
            price_usd: '0.0000284',
            fdv_usd: '2510000000',
            market_cap_usd: '2180000000',
            total_reserve_in_usd: '6420000',
            volume_usd: { h24: '52400000' }
          }
        },
        included: [
          {
            id: 'p_ray',
            type: 'pool',
            attributes: {
              address: POOL_BONK_RAY,
              name: 'BONK / SOL',
              pool_created_at: '2023-01-05T00:00:00Z',
              reserve_in_usd: '2450000',
              volume_usd: { h24: '28500000' },
              transactions: { h24: { buys: 9400, sells: 8900 } }
            },
            relationships: { dex: { data: { id: 'raydium-clmm' } } }
          },
          {
            id: 'p_orca',
            type: 'pool',
            attributes: {
              address: POOL_BONK_ORCA,
              name: 'BONK / USDC',
              pool_created_at: '2023-06-11T00:00:00Z',
              base_token_liquidity_usd: '390000',
              quote_token_liquidity_usd: '390000',
              volume_usd: { h24: '4800000' },
              transactions: { h24: { buys: 1450, sells: 1310 } }
            },
            relationships: { dex: { data: { id: 'orca-whirlpool' } } }
          },
          {
            id: 'p_small',
            type: 'pool',
            attributes: {
              address: 'ShallowPool1111111111111111111111111111111',
              name: 'BONK / PYUSD',
              pool_created_at: '2025-03-01T00:00:00Z',
              reserve_in_usd: '18500',
              volume_usd: { h24: '72000' },
              transactions: { h24: { buys: 85, sells: 64 } }
            },
            relationships: { dex: { data: { id: 'meteora' } } }
          }
        ]
      }),
      { status: 200 }
    );
  }
  if (url.includes(`/tokens/${BONK}/top_holders`)) {
    return new Response(JSON.stringify({ data: { attributes: { holders: [] } } }), { status: 200 });
  }
  if (url.includes(`/tokens/${BONK}/holders_chart`)) {
    return new Response(
      JSON.stringify({
        data: {
          attributes: {
            token_holders_list: [
              ['2026-12-02', 899100],
              ['2026-12-03', 901400],
              ['2026-12-04', 903900],
              ['2026-12-05', 906200],
              ['2026-12-06', 909500],
              ['2026-12-07', 911800],
              ['2026-12-08', 914250]
            ]
          }
        }
      }),
      { status: 200 }
    );
  }
  if (url.includes(`/tokens/${BONK}/trades`)) {
    return new Response(
      JSON.stringify({
        data: [
          { id: '1', type: 'trade', attributes: { kind: 'buy', volume_in_usd: '2400', is_anomalous: false } },
          { id: '2', type: 'trade', attributes: { kind: 'buy', volume_in_usd: '1950', is_anomalous: false } },
          { id: '3', type: 'trade', attributes: { kind: 'sell', volume_in_usd: '1620', is_anomalous: false } }
        ]
      }),
      { status: 200 }
    );
  }
  if (url.includes(`/tokens/${JUP}/info`)) {
    return new Response(
      JSON.stringify({
        data: {
          attributes: {
            address: JUP,
            name: 'Jupiter',
            symbol: 'JUP',
            decimals: 6,
            gt_score: 91.2,
            gt_verified: true,
            mint_authority: 'no',
            freeze_authority: 'no',
            developer_holding_percentage: '0.0',
            holders: { count: 642000, distribution_percentage: { top_10: 21.4, '11_20': 8.2, '21_40': 9.4, rest: 61.0 } }
          }
        }
      }),
      { status: 200 }
    );
  }
  if (url.includes(`/tokens/${JUP}?include=top_pools`)) {
    return new Response(
      JSON.stringify({
        data: { attributes: { price_usd: '1.14', fdv_usd: '11400000000', total_reserve_in_usd: '8200000', volume_usd: { h24: '64000000' } } },
        included: [
          {
            id: 'pj_deep',
            type: 'pool',
            attributes: { address: POOL_JUP_RAY, name: 'JUP / USDC', pool_created_at: '2024-01-31T00:00:00Z', reserve_in_usd: '4850000', volume_usd: { h24: '29000000' } },
            relationships: { dex: { data: { id: 'orca-whirlpool' } } }
          },
          {
            id: 'pj_tiny',
            type: 'pool',
            attributes: { address: POOL_JUP_TINY, name: 'JUP / SOL', pool_created_at: '2024-08-12T00:00:00Z', reserve_in_usd: '24000', volume_usd: { h24: '95000' } },
            relationships: { dex: { data: { id: 'raydium' } } }
          }
        ]
      }),
      { status: 200 }
    );
  }
  if (url.includes(`/tokens/${WIF}/info`)) {
    return new Response(
      JSON.stringify({
        data: {
          attributes: {
            address: WIF,
            name: 'MicroCap Demo',
            symbol: 'MCAP',
            gt_score: 48.2,
            mint_authority: 'yes',
            freeze_authority: 'no',
            developer_holding_percentage: '11.4',
            holders: { count: 1420, distribution_percentage: { top_10: 54.0, '11_20': 14.0, '21_40': 11.0, rest: 21.0 } }
          }
        }
      }),
      { status: 200 }
    );
  }
  if (url.includes(`/wallets/${WALLET}/balances`)) {
    return new Response(
      JSON.stringify({
        data: {
          attributes: {
            total_value_usd: '6840.25',
            total_holdings: 3,
            balances: [
              { address: SOL_NATIVE, symbol: 'SOL', name: 'Solana', value_usd: '3920.00', price_usd: '160.00', total_reserve_in_usd: '120000000' },
              { address: BONK, symbol: 'BONK', name: 'Bonk', value_usd: '2140.25', price_usd: '0.0000284', total_reserve_in_usd: '2450000' },
              { address: WIF, symbol: 'MCAP', name: 'MicroCap Demo', value_usd: '780.00', price_usd: '0.18', total_reserve_in_usd: '3200' }
            ]
          }
        }
      }),
      { status: 200 }
    );
  }
  if (url.includes(`/wallets/${WALLET}/pnl`)) {
    return new Response(
      JSON.stringify({ data: { attributes: { total_realized_pnl_usd: '412.60', total_unrealized_pnl_usd: '-94.15', token_stats: [] } } }),
      { status: 200 }
    );
  }
  if (url.includes(`/wallets/${WALLET}/trades`)) {
    const t1 = BASE_EPOCH - (BASE_EPOCH % 60);
    return new Response(
      JSON.stringify({
        data: [
          {
            id: 'wt_jup',
            type: 'trade',
            attributes: {
              pool_address: POOL_JUP_TINY,
              pool_dex: 'raydium',
              tx_hash: '5K9p...8rLm',
              kind: 'buy',
              from_token_address: WSOL,
              to_token_address: JUP,
              price_to_in_usd: '1.168',
              price_from_in_usd: '160',
              volume_in_usd: '2500',
              block_timestamp: new Date((t1 + 18) * 1000).toISOString(),
              is_anomalous: false
            }
          },
          {
            id: 'wt_bonk',
            type: 'trade',
            attributes: {
              pool_address: POOL_BONK_RAY,
              pool_dex: 'raydium-clmm',
              tx_hash: '3M2v...9qZx',
              kind: 'sell',
              from_token_address: BONK,
              to_token_address: WSOL,
              price_from_in_usd: '0.0000283',
              price_to_in_usd: '160',
              volume_in_usd: '1200',
              block_timestamp: new Date((t1 - 45) * 1000).toISOString(),
              is_anomalous: false
            }
          }
        ]
      }),
      { status: 200 }
    );
  }
  if (url.includes(`/pools/${POOL_JUP_TINY}/ohlcv/minute`)) {
    const c1 = BASE_EPOCH - (BASE_EPOCH % 60);
    return new Response(
      JSON.stringify({
        meta: { base: { address: JUP, symbol: 'JUP' }, quote: { address: WSOL, symbol: 'SOL' } },
        data: { attributes: { ohlcv_list: [[c1, 1.14, 1.17, 1.135, 1.16, 48000]] } }
      }),
      { status: 200 }
    );
  }
  if (url.includes(`/pools/${POOL_BONK_RAY}/ohlcv/minute`)) {
    const c0 = BASE_EPOCH - (BASE_EPOCH % 60) - 60;
    return new Response(
      JSON.stringify({
        meta: { base: { address: BONK, symbol: 'BONK' }, quote: { address: WSOL, symbol: 'SOL' } },
        data: { attributes: { ohlcv_list: [[c0, 0.0000284, 0.0000286, 0.0000282, 0.0000285, 145000]] } }
      }),
      { status: 200 }
    );
  }
  return new Response(JSON.stringify({ error: 'Not found in QA fixture' }), { status: 404 });
}

function qaRpcFetch(_url, init) {
  const body = JSON.parse(init.body);
  if (body.method === 'getLatestBlockhash') {
    return new Response(
      JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { value: { blockhash: BLOCKHASH, lastValidBlockHeight: 300000000 } } }),
      { status: 200 }
    );
  }
  if (body.method === 'getAccountInfo') {
    const addr = body.params?.[0];
    if (addr === BONK || addr === JUP || addr === WIF) {
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { value: { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: { parsed: { type: 'mint' } } } } }),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { value: { owner: '11111111111111111111111111111111' } } }),
      { status: 200 }
    );
  }
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { value: null } }), { status: 200 });
}

const port = Number(process.env.QA_PORT || 3012);
const app = createApp({
  env: { COINGECKO_API_KEY: 'QA-FIXTURE-KEY', SOLANA_RPC_URL: 'https://rpc.example' },
  fetchImpl: qaCoinGeckoFetch,
  rpcFetchImpl: qaRpcFetch
});

const server = http.createServer(app);
server.listen(port, '127.0.0.1', () => {
  console.log(`QA fixture server running at http://127.0.0.1:${port}`);
});
