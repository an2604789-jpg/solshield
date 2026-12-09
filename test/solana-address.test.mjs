import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateSolanaAddress, parseTradeUsd, extractSolanaInput } from '../src/utils/solana-address.mjs';

describe('solana-address helpers', () => {
  it('accepts valid 32-byte Base58 mints and wallets with trimming', () => {
    const bonk = validateSolanaAddress('  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263  ');
    assert.deepEqual(bonk, {
      valid: true,
      normalized: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
    });
  });

  it('rejects invalid Base58 characters, wrong byte lengths, and empty strings', () => {
    assert.equal(validateSolanaAddress('').valid, false);
    assert.equal(validateSolanaAddress('   ').valid, false);
    assert.equal(validateSolanaAddress('0x1234567890abcdef').valid, false);
    assert.equal(validateSolanaAddress('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB26O').valid, false);
    assert.equal(validateSolanaAddress('11111').valid, false);
  });

  it('clamps and parses tradeUsd inputs safely', () => {
    assert.equal(parseTradeUsd('2500'), 2500);
    assert.equal(parseTradeUsd('not-a-number', 500), 500);
    assert.equal(parseTradeUsd(-10, 500), 500);
    assert.equal(parseTradeUsd(0, 500), 500);
    assert.equal(parseTradeUsd(5_000_000, 500), 1_000_000);
  });

  it('extracts Solana addresses from DEX/explorer URLs, classifies queries, and rejects EVM inputs', () => {
    const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
    const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
    const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const WALLET = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
    const POOL = '5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9';

    assert.deepEqual(extractSolanaInput(BONK), {
      type: 'address',
      address: BONK,
      kindHint: null,
      extractedFromUrl: false,
      maybePool: false,
      sourceHost: null
    });

    const jupSwap = extractSolanaInput(`https://jup.ag/swap/SOL-${BONK}`);
    assert.equal(jupSwap.type, 'address');
    assert.equal(jupSwap.address, BONK);
    assert.equal(jupSwap.kindHint, 'token');
    assert.equal(jupSwap.extractedFromUrl, true);

    const jupQuery = extractSolanaInput(`https://jup.ag/swap?inputMint=${USDC}&outputMint=${JUP}`);
    assert.equal(jupQuery.type, 'address');
    assert.equal(jupQuery.address, JUP);
    assert.equal(jupQuery.kindHint, 'token');

    const ray = extractSolanaInput(`raydium.io/swap/?inputCurrency=sol&outputCurrency=${JUP}`);
    assert.equal(ray.type, 'address');
    assert.equal(ray.address, JUP);
    assert.equal(ray.kindHint, 'token');

    const pump = extractSolanaInput(`https://pump.fun/coin/${BONK}`);
    assert.equal(pump.type, 'address');
    assert.equal(pump.address, BONK);
    assert.equal(pump.kindHint, 'token');

    const dex = extractSolanaInput(`https://dexscreener.com/solana/${POOL}`);
    assert.equal(dex.type, 'address');
    assert.equal(dex.address, POOL);
    assert.equal(dex.kindHint, 'token');
    assert.equal(dex.maybePool, true);

    const solTok = extractSolanaInput(`https://solscan.io/token/${JUP}`);
    assert.equal(solTok.kindHint, 'token');
    assert.equal(solTok.address, JUP);

    const solAcc = extractSolanaInput(`https://solscan.io/account/${WALLET}`);
    assert.equal(solAcc.kindHint, 'wallet');
    assert.equal(solAcc.address, WALLET);

    assert.deepEqual(extractSolanaInput('  $POPCAT  '), { type: 'query', query: 'POPCAT' });
    assert.deepEqual(extractSolanaInput('BONK'), { type: 'query', query: 'BONK' });

    assert.equal(extractSolanaInput('0x1234567890abcdef1234').type, 'invalid');
    assert.equal(extractSolanaInput('').type, 'invalid');
    assert.equal(extractSolanaInput('x').type, 'invalid');
  });
});
