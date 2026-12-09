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

const WSOL_MINT = 'So11111111111111111111111111111111111111112';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const COMMON_QUOTE_MINTS = new Set([WSOL_MINT, USDC_MINT, USDT_MINT]);
const KNOWN_DEX_HOST_RE = /^(?:www\.)?(?:jup\.ag|raydium\.io|dexscreener\.com|pump\.fun|solscan\.io|birdeye\.so|geckoterminal\.com)(?:\/|$)/i;

function pickPreferredSolanaAddress(candidates) {
  const valid = [];
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const check = validateSolanaAddress(raw);
    if (check.valid) valid.push(check.normalized);
  }
  if (valid.length === 0) return null;
  return valid.find((addr) => !COMMON_QUOTE_MINTS.has(addr)) || valid[0];
}

function collectUrlCandidates(parsedUrl) {
  const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  const segments = parsedUrl.pathname
    .split('/')
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    })
    .filter(Boolean);
  const candidates = [];
  let kindHint = null;
  let maybePool = false;

  if (host === 'jup.ag') {
    kindHint = 'token';
    for (const key of ['buy', 'outputMint', 'sell', 'inputMint']) {
      candidates.push(parsedUrl.searchParams.get(key));
    }
    const swapIdx = segments.indexOf('swap');
    if (swapIdx !== -1 && segments[swapIdx + 1]) {
      for (const part of segments[swapIdx + 1].split('-')) {
        candidates.push(part);
      }
    }
    const tokIdx = segments.indexOf('tokens');
    if (tokIdx !== -1 && segments[tokIdx + 1]) {
      candidates.push(segments[tokIdx + 1]);
    }
  } else if (host === 'raydium.io') {
    kindHint = 'token';
    for (const key of ['outputMint', 'outputCurrency', 'inputMint', 'inputCurrency']) {
      candidates.push(parsedUrl.searchParams.get(key));
    }
  } else if (host === 'pump.fun') {
    kindHint = 'token';
    const coinIdx = segments.indexOf('coin');
    if (coinIdx !== -1 && segments[coinIdx + 1]) {
      candidates.push(segments[coinIdx + 1]);
    } else if (segments[0]) {
      candidates.push(segments[0]);
    }
  } else if (host === 'solscan.io') {
    if (segments[0] === 'token' && segments[1]) {
      kindHint = 'token';
      candidates.push(segments[1]);
    } else if (segments[0] === 'account' && segments[1]) {
      kindHint = 'wallet';
      candidates.push(segments[1]);
    }
  } else if (host === 'birdeye.so') {
    if (segments[0] === 'token' && segments[1]) {
      kindHint = 'token';
      candidates.push(segments[1]);
    }
  } else if (host === 'dexscreener.com') {
    if (segments[0]?.toLowerCase() === 'solana' && segments[1]) {
      kindHint = 'token';
      maybePool = true;
      candidates.push(segments[1]);
    }
  } else if (host === 'geckoterminal.com') {
    if (segments[0]?.toLowerCase() === 'solana' && segments[1] === 'tokens' && segments[2]) {
      kindHint = 'token';
      maybePool = false;
      candidates.push(segments[2]);
    } else if (segments[0]?.toLowerCase() === 'solana' && segments[1] === 'pools' && segments[2]) {
      kindHint = 'token';
      maybePool = true;
      candidates.push(segments[2]);
    }
  }

  let address = pickPreferredSolanaAddress(candidates);
  if (!address) {
    const fallbackCandidates = [...parsedUrl.searchParams.values()];
    for (const seg of segments) {
      fallbackCandidates.push(seg);
      if (seg.includes('-')) {
        fallbackCandidates.push(...seg.split('-'));
      }
    }
    address = pickPreferredSolanaAddress(fallbackCandidates);
  }

  return { address, kindHint, maybePool };
}

/**
 * Classifies arbitrary user input into a canonical Solana address, DEX/explorer URL extraction,
 * plain-text token search query, or validation error.
 */
export function extractSolanaInput(rawInput) {
  if (typeof rawInput !== 'string') {
    return { type: 'invalid', reason: 'Enter a token name, DEX URL, or Solana address.' };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { type: 'invalid', reason: 'Enter a token name, DEX URL, or Solana address.' };
  }

  const directCheck = validateSolanaAddress(trimmed);
  if (directCheck.valid) {
    return {
      type: 'address',
      address: directCheck.normalized,
      kindHint: null,
      extractedFromUrl: false,
      maybePool: false,
      sourceHost: null
    };
  }

  if (/^https?:\/\//i.test(trimmed) || KNOWN_DEX_HOST_RE.test(trimmed)) {
    const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    let parsed;
    try {
      parsed = new URL(normalizedUrl);
    } catch {
      return { type: 'invalid', reason: 'No valid Solana token or wallet address found in that URL.' };
    }
    const { address, kindHint, maybePool } = collectUrlCandidates(parsed);
    if (!address) {
      return { type: 'invalid', reason: 'No valid Solana token or wallet address found in that URL.' };
    }
    return {
      type: 'address',
      address,
      kindHint,
      extractedFromUrl: true,
      maybePool,
      sourceHost: parsed.hostname
    };
  }

  if (/^0x[a-fA-F0-9]{10,}$/.test(trimmed)) {
    return {
      type: 'invalid',
      reason: 'EVM (0x...) addresses are not supported — enter a Solana token name or Base58 address.'
    };
  }

  const cleaned = trimmed.replace(/^\$+/, '').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > 48 || !/[a-zA-Z0-9]/.test(cleaned)) {
    return { type: 'invalid', reason: 'Enter at least 2 characters to search Solana tokens.' };
  }

  return { type: 'query', query: cleaned };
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
