import { PublicKey } from '@solana/web3.js';

const BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Validates that an input string is a canonical 32-byte Base58 Solana public key.
 * Note: Mint addresses and wallet public keys share the same 32-byte format; type resolution
 * is handled separately by RPC/CoinGecko inspection or explicit user selection.
 */
export function validateSolanaAddress(input) {
  if (typeof input !== 'string') {
    return { valid: false, normalized: null, reason: 'Address must be a string' };
  }
  const trimmed = input.trim();
  if (!trimmed || !BASE58_REGEX.test(trimmed)) {
    return { valid: false, normalized: null, reason: 'Invalid Solana Base58 format' };
  }
  try {
    const pubkey = new PublicKey(trimmed);
    const bytes = pubkey.toBytes();
    if (bytes.length !== 32) {
      return { valid: false, normalized: null, reason: 'Address must decode to 32 bytes' };
    }
    return { valid: true, normalized: pubkey.toBase58() };
  } catch {
    return { valid: false, normalized: null, reason: 'Invalid Solana public key checksum/length' };
  }
}

/**
 * Parses a positive finite USD trade amount clamped to [1, 1_000_000].
 */
export function parseTradeUsd(raw, fallback = 500) {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    return fallback;
  }
  return Math.min(1_000_000, Math.round(num * 100) / 100);
}
