import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractPoolReserveUsd,
  estimatePoolPriceImpact,
  analyzeTokenShield
} from '../src/engine/token-shield.mjs';

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

function makeSafeFixtures() {
  const nowIso = '2026-12-08T12:00:00Z';
  return {
    infoPayload: {
      data: {
        attributes: {
          address: MINT,
          name: 'Bonk',
          symbol: 'BONK',
          decimals: 5,
          image_url: 'https://assets.example/bonk.png',
          coingecko_coin_id: 'bonk',
          gt_score: 86.5,
          gt_score_details: { pool: 92, transaction: 88, creation: 95, info: 80, holders: 78 },
          gt_verified: true,
          mint_authority: 'no',
          freeze_authority: 'no',
          developer_address: 'Dev111111111111111111111111111111111111111',
          developer_holding_percentage: '0.2',
          holders: {
            count: 912000,
            distribution_percentage: { top_10: 18.4, '11_20': 7.1, '21_40': 8.2, rest: 66.3 }
          },
          launchpad_details: {
            graduation_percentage: 100,
            completed: true
          }
        }
      }
    },
    tokenPoolsPayload: {
      data: {
        attributes: {
          price_usd: '0.000028',
          fdv_usd: '2450000000',
          market_cap_usd: '2100000000',
          total_reserve_in_usd: '5800000',
          volume_usd: { h24: '48000000' }
        }
      },
      included: [
        {
          id: 'solana_pool_deep',
          type: 'pool',
          attributes: {
            address: 'PoolDeep1111111111111111111111111111111111',
            name: 'BONK / SOL',
            pool_created_at: '2023-01-05T00:00:00Z',
            base_token_liquidity_usd: '600000',
            quote_token_liquidity_usd: '600000',
            volume_usd: { h24: '22000000' },
            transactions: { h24: { buys: 4200, sells: 3900 } }
          },
          relationships: { dex: { data: { id: 'raydium-clmm' } } }
        },
        {
          id: 'solana_pool_shallow',
          type: 'pool',
          attributes: {
            address: 'PoolShallow1111111111111111111111111111111',
            name: 'BONK / USDC',
            pool_created_at: '2024-05-01T00:00:00Z',
            reserve_in_usd: '25000',
            volume_usd: { h24: '90000' },
            transactions: { h24: { buys: 120, sells: 110 } }
          },
          relationships: { dex: { data: { id: 'orca' } } }
        }
      ]
    },
    topHoldersPayload: {
      data: {
        attributes: {
          last_updated_at: nowIso,
          holders: [
            { rank: 1, address: 'H1', label: 'Raydium Vault', percentage: '5.1', value: '1000000', total_buy_count: 10, total_sell_count: 2 },
            { rank: 2, address: 'H2', label: null, percentage: '4.2', value: '820000', total_buy_count: 4, total_sell_count: 1 }
          ]
        }
      }
    },
    holdersChartPayload: {
      data: {
        attributes: {
          token_holders_list: [
            ['2026-12-01', 900000],
            ['2026-12-03', 903500],
            ['2026-12-05', 907800],
            ['2026-12-08', 912000]
          ]
        }
      }
    },
    tradesPayload: {
      data: [
        { id: 't1', type: 'trade', attributes: { kind: 'buy', volume_in_usd: '1800', is_anomalous: false, block_timestamp: nowIso } },
        { id: 't2', type: 'trade', attributes: { kind: 'buy', volume_in_usd: '1400', is_anomalous: false, block_timestamp: nowIso } },
        { id: 't3', type: 'trade', attributes: { kind: 'sell', volume_in_usd: '1100', is_anomalous: false, block_timestamp: nowIso } },
        { id: 't4', type: 'trade', attributes: { kind: 'sell', volume_in_usd: '99999999', is_anomalous: true, block_timestamp: nowIso } }
      ]
    }
  };
}

describe('token-shield pure engine', () => {
  it('extracts pool reserve from reserve_in_usd or split base/quote liquidity fields', () => {
    assert.equal(extractPoolReserveUsd({ reserve_in_usd: '42500.5' }), 42500.5);
    assert.equal(
      extractPoolReserveUsd({ base_token_liquidity_usd: '1200', quote_token_liquidity_usd: '800' }),
      2000
    );
    assert.equal(extractPoolReserveUsd({}), 0);
  });

  it('estimates constant-product price impact safely including zero-reserve pools', () => {
    const impact = estimatePoolPriceImpact(500, 10000);
    assert.equal(Number(impact.impactPct.toFixed(2)), 4.76);
    assert.equal(impact.impactBps, 476);

    const zero = estimatePoolPriceImpact(500, 0);
    assert.equal(zero.impactPct, 100);
    assert.equal(zero.impactBps, 10000);
  });

  it('scores a mature token with renounced authorities and deep liquidity as SAFE', () => {
    const result = analyzeTokenShield({ mint: MINT, tradeUsd: 500, ...makeSafeFixtures() });
    assert.equal(result.verdict, 'SAFE');
    assert.ok(result.score >= 75, `Expected score >= 75, got ${result.score}`);
    assert.equal(result.checks.length, 5);
    assert.equal(result.bestPool.dex, 'raydium-clmm');
    assert.equal(result.bestPool.reserveUsd, 1200000);
    assert.ok(result.poolSavingsUsd > 5, 'Expected savings vs shallow pool > $5');
    // Anomalous 99M sell must be ignored
    assert.equal(result.recentFlow.sellVolumeUsd, 1100);
    assert.equal(result.holderTrend.change7d, 12000);
  });

  it('forces HIGH RISK when mint/freeze authorities remain active or liquidity is shallow', () => {
    const f = makeSafeFixtures();
    f.infoPayload.data.attributes.mint_authority = 'yes';
    f.infoPayload.data.attributes.freeze_authority = 'yes';
    f.infoPayload.data.attributes.developer_holding_percentage = '18.5';
    f.infoPayload.data.attributes.holders.distribution_percentage.top_10 = 72;
    f.tokenPoolsPayload.included = [
      {
        id: 'tiny',
        type: 'pool',
        attributes: {
          address: 'TinyPool',
          name: 'SCAM / SOL',
          pool_created_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
          reserve_in_usd: '2200'
        },
        relationships: { dex: { data: { id: 'pumpswap' } } }
      }
    ];
    f.holdersChartPayload = null;
    f.topHoldersPayload = null;

    const result = analyzeTokenShield({ mint: MINT, tradeUsd: 1000, ...f });
    assert.equal(result.verdict, 'HIGH RISK');
    assert.ok(result.score < 45);
    assert.equal(result.checks.find((c) => c.id === 'authority').status, 'FAIL');
    assert.equal(result.checks.find((c) => c.id === 'holder_trend').status, 'UNKNOWN');
  });

  it('flags slight negative holder change as WARN without double sign', () => {
    const f = makeSafeFixtures();
    f.holdersChartPayload.data.attributes.token_holders_list = [
      ['2026-12-01', 825164],
      ['2026-12-08', 824824]
    ];
    const result = analyzeTokenShield({ mint: MINT, tradeUsd: 500, ...f });
    const trendCheck = result.checks.find((c) => c.id === 'holder_trend');
    assert.equal(trendCheck.status, 'WARN');
    assert.equal(result.holderTrend.changePct, -0.04);
    assert.equal(trendCheck.summary.includes('+-'), false);
    assert.equal(trendCheck.detail.includes('Added -'), false);
  });
});
