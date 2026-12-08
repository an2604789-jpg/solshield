import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectAuditableTrades,
  computeTradeSlippage,
  analyzeWalletReceipt
} from '../src/engine/wallet-receipt.mjs';

const SOL_NATIVE = '11111111111111111111111111111111';
const WSOL = 'So11111111111111111111111111111111111111112';
const TOKEN_A = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const TOKEN_RISKY = 'RiskyMint1111111111111111111111111111111111';
const POOL_1 = 'PoolOne1111111111111111111111111111111111111';
const POOL_2 = 'PoolTwo1111111111111111111111111111111111111';
const POOL_DEEP = 'PoolDeep222222222222222222222222222222222222';

describe('wallet-receipt pure engine', () => {
  it('filters anomalous trades, deduplicates per pool+minute, and caps at 8', () => {
    const trades = Array.from({ length: 12 }, (_, idx) => ({
      id: `t-${idx}`,
      type: 'trade',
      attributes: {
        pool_address: idx < 2 ? POOL_1 : `Pool${idx}11111111111111111111111111111111111`,
        tx_hash: `sig-${idx}`,
        kind: 'buy',
        from_token_address: WSOL,
        to_token_address: TOKEN_A,
        volume_in_usd: '500',
        price_to_in_usd: '1.02',
        block_timestamp: idx < 2 ? '2026-12-08T10:00:15Z' : `2026-12-08T09:${String(50 - idx).padStart(2, '0')}:00Z`,
        is_anomalous: idx === 3
      }
    }));

    const selected = selectAuditableTrades({ data: trades }, 8);
    assert.equal(selected.length, 8);
    assert.equal(selected.some((t) => t.txHash === 'sig-3'), false);
    // Only one of sig-0 / sig-1 from same pool+minute kept
    assert.equal(selected.filter((t) => t.poolAddress === POOL_1).length, 1);
  });

  it('computes directional buy and sell slippage against minute candle open and guards missing/stale OHLCV', () => {
    const baseEpoch = 1765188000; // exact minute start
    const buyTrade = {
      txHash: 'sig-buy',
      poolAddress: POOL_1,
      poolDex: 'raydium',
      blockTimestamp: new Date((baseEpoch + 12) * 1000).toISOString(),
      kind: 'buy',
      fromTokenAddress: WSOL,
      toTokenAddress: TOKEN_A,
      priceFromInUsd: '140',
      priceToInUsd: '1.03', // paid 3% above 1.00 open!
      volumeUsd: 1000
    };
    const ohlcv = {
      meta: { base: { address: TOKEN_A, symbol: 'JUP' }, quote: { address: WSOL, symbol: 'SOL' } },
      data: {
        attributes: {
          ohlcv_list: [
            [baseEpoch, 1.0, 1.04, 0.99, 1.02, 50000],
            [baseEpoch - 60, 0.98, 1.01, 0.98, 1.0, 40000]
          ]
        }
      }
    };

    const buyRes = computeTradeSlippage({ trade: buyTrade, ohlcvPayload: ohlcv });
    assert.equal(buyRes.matched, true);
    assert.equal(buyRes.slippageBps, 300);
    assert.equal(buyRes.adverseCostUsd, 30);

    // Favorable sell above open -> 0 adverse cost, negative slippageBps
    const sellFavorable = {
      ...buyTrade,
      txHash: 'sig-sell-good',
      kind: 'sell',
      fromTokenAddress: TOKEN_A,
      toTokenAddress: WSOL,
      priceFromInUsd: '1.02', // sold 2% higher than open
      priceToInUsd: '140',
      volumeUsd: 1000
    };
    const sellRes = computeTradeSlippage({ trade: sellFavorable, ohlcvPayload: ohlcv });
    assert.equal(sellRes.matched, true);
    assert.equal(sellRes.slippageBps, -200);
    assert.equal(sellRes.adverseCostUsd, 0);
    assert.ok(sellRes.netDeltaUsd < 0);

    // Stale candle (> 300s old) -> unpriced
    const stale = computeTradeSlippage({
      trade: { ...buyTrade, blockTimestamp: new Date((baseEpoch + 600) * 1000).toISOString() },
      ohlcvPayload: ohlcv
    });
    assert.equal(stale.matched, false);
    assert.equal(Number.isNaN(stale.adverseCostUsd), false);
  });

  it('sums strictly adverse slippage cost, flags current deeper pools, and audits active authorities in holdings', () => {
    const baseEpoch = 1765188000;
    const trades = [
      {
        txHash: 'sig-1',
        poolAddress: POOL_1,
        poolDex: 'orca',
        blockTimestamp: new Date((baseEpoch + 20) * 1000).toISOString(),
        kind: 'buy',
        fromTokenAddress: WSOL,
        toTokenAddress: TOKEN_A,
        priceToInUsd: '1.02',
        priceFromInUsd: '140',
        volumeUsd: 1000
      },
      {
        txHash: 'sig-2',
        poolAddress: POOL_DEEP,
        poolDex: 'raydium-clmm',
        blockTimestamp: new Date((baseEpoch + 80) * 1000).toISOString(),
        kind: 'sell',
        fromTokenAddress: TOKEN_A,
        toTokenAddress: WSOL,
        priceFromInUsd: '1.05', // favorable sell -> must NOT reduce $20 adverse cost!
        priceToInUsd: '140',
        volumeUsd: 1000
      }
    ];

    const receipt = analyzeWalletReceipt({
      address: 'Wallet1111111111111111111111111111111111111',
      balancesPayload: {
        data: {
          attributes: {
            total_value_usd: '2500.5',
            total_holdings: 2,
            balances: [
              { address: SOL_NATIVE, symbol: 'SOL', name: 'Solana', value_usd: '1500', price_usd: '150', total_reserve_in_usd: '50000000' },
              { address: TOKEN_RISKY, symbol: 'RUG', name: 'RugTest', value_usd: '1000.5', price_usd: '0.01', total_reserve_in_usd: '1200' }
            ]
          }
        }
      },
      pnlPayload: {
        data: { attributes: { total_realized_pnl_usd: '-40', total_unrealized_pnl_usd: '120', token_stats: [] } }
      },
      trades,
      ohlcvByPool: {
        [POOL_1]: {
          meta: { base: { address: TOKEN_A, symbol: 'JUP' }, quote: { address: WSOL, symbol: 'SOL' } },
          data: { attributes: { ohlcv_list: [[baseEpoch, 1.0, 1.03, 0.99, 1.01, 20000]] } }
        },
        [POOL_DEEP]: {
          meta: { base: { address: TOKEN_A, symbol: 'JUP' }, quote: { address: WSOL, symbol: 'SOL' } },
          data: { attributes: { ohlcv_list: [[baseEpoch + 60, 1.0, 1.06, 1.0, 1.05, 25000]] } }
        }
      },
      topPoolsByMint: {
        [TOKEN_A]: {
          included: [
            { attributes: { address: POOL_1, name: 'JUP / SOL', reserve_in_usd: '20000' }, relationships: { dex: { data: { id: 'orca' } } } },
            { attributes: { address: POOL_DEEP, name: 'JUP / USDC', reserve_in_usd: '4000000' }, relationships: { dex: { data: { id: 'raydium-clmm' } } } }
          ]
        }
      },
      tokenInfoByMint: {
        [TOKEN_RISKY]: {
          data: {
            attributes: {
              symbol: 'RUG',
              mint_authority: 'yes',
              freeze_authority: 'no',
              developer_holding_percentage: '14'
            }
          }
        }
      }
    });

    assert.equal(receipt.totalSlippageCostUsd, 20);
    assert.ok(receipt.netExecutionDeltaUsd < 0);
    assert.equal(receipt.comparisonBasis, 'current_top_pools');
    assert.equal(receipt.deeperPoolCount, 1);
    assert.equal(receipt.swaps[0].deeperPool.address, POOL_DEEP);
    assert.equal(receipt.riskyHoldings.length, 1);
    assert.equal(receipt.riskyHoldings[0].symbol, 'RUG');
    assert.equal(receipt.riskyHoldings[0].mintAuthorityActive, true);
  });
});
