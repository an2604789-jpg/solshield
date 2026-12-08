import { PublicKey, Transaction, TransactionInstruction } from '@solana/web3.js';
import { parseTradeUsd, validateSolanaAddress } from '../utils/solana-address.mjs';

export const SOLSHIELD_MEMO_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

export const ACTION_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Action-Version, X-Blockchain-Ids',
  'X-Action-Version': '2.2',
  'X-Blockchain-Ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'
});

export function buildActionsManifest() {
  return {
    rules: [
      { pathPattern: '/shield/**', apiPath: '/api/actions/shield' },
      { pathPattern: '/api/actions/**', apiPath: '/api/actions/shield' }
    ]
  };
}

export function buildShieldActionMetadata({ mint, tradeUsd = 500, shield, baseUrl }) {
  const cleanBase = (baseUrl || 'http://localhost:3000').replace(/\/+$/, '');
  const safeUsd = parseTradeUsd(tradeUsd, 500);
  const symbol = shield?.symbol || 'TOKEN';
  const verdict = shield?.verdict || 'CHECKED';
  const score = shield?.score ?? '--';
  const summary = shield?.headline || 'Inspect token safety and record a pre-swap SPL Memo attestation.';

  return {
    type: 'action',
    icon: `${cleanBase}/assets/shield-icon.png`,
    title: `SolShield: ${symbol} — ${verdict} (${score}/100)`,
    description: `${summary} Powered by CoinGecko Onchain API (computed risk estimate, not financial advice).`,
    label: `Stamp ${symbol} Shield ($${safeUsd})`,
    links: {
      actions: [
        {
          type: 'transaction',
          label: `Stamp $${100} Check`,
          href: `/api/actions/shield?mint=${mint}&tradeUsd=100`
        },
        {
          type: 'transaction',
          label: `Stamp $${500} Check`,
          href: `/api/actions/shield?mint=${mint}&tradeUsd=500`
        },
        {
          type: 'transaction',
          label: `Stamp $${2500} Check`,
          href: `/api/actions/shield?mint=${mint}&tradeUsd=2500`
        },
        {
          type: 'transaction',
          label: 'Custom Size (USD)',
          href: `/api/actions/shield?mint=${mint}&tradeUsd={amount}`,
          parameters: [
            {
              name: 'amount',
              label: 'Intended trade size (USD)',
              required: true
            }
          ]
        }
      ]
    }
  };
}

async function fetchLatestBlockhash(rpcUrl, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getLatestBlockhash',
      params: [{ commitment: 'finalized' }]
    }),
    signal: AbortSignal.timeout(6_000)
  });
  if (!res.ok) {
    throw Object.assign(new Error(`Solana RPC getLatestBlockhash failed (HTTP ${res.status})`), {
      statusCode: 502,
      code: 'RPC_ERROR'
    });
  }
  const payload = await res.json();
  const blockhash = payload?.result?.value?.blockhash;
  if (!blockhash) {
    throw Object.assign(new Error('Solana RPC omitted recent blockhash'), {
      statusCode: 502,
      code: 'RPC_ERROR'
    });
  }
  return blockhash;
}

/**
 * Builds an unsigned Solana SPL Memo v2 transaction encoding a SolShield safety stamp.
 */
export async function buildShieldMemoTransaction({
  account,
  mint,
  tradeUsd = 500,
  shield,
  rpcUrl = 'https://api.mainnet-beta.solana.com',
  fetchImpl = globalThis.fetch
}) {
  const acctCheck = validateSolanaAddress(account);
  if (!acctCheck.valid) {
    throw Object.assign(new Error('Invalid Solana signer account in request body'), {
      statusCode: 400,
      code: 'INVALID_ACCOUNT'
    });
  }
  const mintCheck = validateSolanaAddress(mint);
  if (!mintCheck.valid) {
    throw Object.assign(new Error('Invalid Solana token mint'), {
      statusCode: 400,
      code: 'INVALID_MINT'
    });
  }

  const safeUsd = parseTradeUsd(tradeUsd, 500);
  const symbolClean = String(shield?.symbol || 'TOKEN').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 16) || 'TOKEN';
  const verdictClean = String(shield?.verdict || 'CHECKED').replace(/[^a-zA-Z0-9_ -]/g, '');
  const scoreClean = Number.isFinite(Number(shield?.score)) ? Math.round(Number(shield.score)) : 0;
  const ts = Math.floor(Date.now() / 1000);
  const memoText = `solshield:v1|mint=${mintCheck.normalized}|symbol=${symbolClean}|verdict=${verdictClean}|score=${scoreClean}|tradeUsd=${safeUsd}|ts=${ts}`;

  const blockhash = await fetchLatestBlockhash(rpcUrl, fetchImpl);
  const signerPubkey = new PublicKey(acctCheck.normalized);
  const tx = new Transaction({
    feePayer: signerPubkey,
    recentBlockhash: blockhash
  });
  tx.add(
    new TransactionInstruction({
      keys: [{ pubkey: signerPubkey, isSigner: true, isWritable: false }],
      programId: new PublicKey(SOLSHIELD_MEMO_PROGRAM_ID),
      data: Buffer.from(memoText, 'utf8')
    })
  );

  const serialized = await tx.serialize({
    requireAllSignatures: false,
    verifySignatures: false
  });

  return {
    type: 'transaction',
    transaction: Buffer.from(serialized).toString('base64'),
    message: `Record immutable SolShield check (${symbolClean}: ${verdictClean} ${scoreClean}/100) via SPL Memo`,
    memoText
  };
}
