import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateSolanaAddress, parseTradeUsd } from '../src/utils/solana-address.mjs';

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
});
