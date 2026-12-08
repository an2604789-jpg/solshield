import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Transaction } from '@solana/web3.js';
import {
  SOLSHIELD_MEMO_PROGRAM_ID,
  buildActionsManifest,
  buildShieldActionMetadata,
  buildShieldMemoTransaction
} from '../src/actions/blink.mjs';
import { createShieldService } from '../src/service/shield-service.mjs';
import { CoinGeckoError } from '../src/coingecko-client.mjs';

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const ACCOUNT = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
const BLOCKHASH = '4vJ9JU1bJJE96FWSJKvHsmxeFADCg4gpZQff4P3bkLKi';

describe('solana actions blink builder & shield service', () => {
  it('builds valid actions.json manifest and v2.2 metadata with dynamic public icon', () => {
    const manifest = buildActionsManifest();
    assert.deepEqual(manifest, {
      rules: [
        { pathPattern: '/shield/**', apiPath: '/api/actions/shield' },
        { pathPattern: '/api/actions/**', apiPath: '/api/actions/shield' }
      ]
    });

    const meta = buildShieldActionMetadata({
      mint: MINT,
      tradeUsd: 500,
      shield: {
        symbol: 'BONK',
        name: 'Bonk',
        verdict: 'SAFE',
        score: 88,
        headline: 'Authorities renounced and deep Solana liquidity.'
      },
      baseUrl: 'https://solshield.example'
    });
    assert.equal(meta.type, 'action');
    assert.equal(meta.icon, 'https://solshield.example/assets/shield-icon.png');
    assert.ok(meta.title.includes('BONK'));
    assert.ok(meta.title.includes('SAFE'));
    assert.equal(meta.links.actions.length >= 4, true);
  });

  it('serializes a valid zero-transfer SPL Memo v2 transaction round-trippable by @solana/web3.js', async () => {
    const res = await buildShieldMemoTransaction({
      account: ACCOUNT,
      mint: MINT,
      tradeUsd: 500,
      shield: { symbol: 'BONK', verdict: 'SAFE', score: 88 },
      rpcUrl: 'https://rpc.example',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: { value: { blockhash: BLOCKHASH, lastValidBlockHeight: 300000000 } }
          }),
          { status: 200 }
        )
    });

    assert.equal(res.type, 'transaction');
    assert.ok(res.memoText.startsWith('solshield:v1|mint=DezXAZ8z'));

    const tx = Transaction.from(Buffer.from(res.transaction, 'base64'));
    assert.equal(tx.feePayer.toBase58(), ACCOUNT);
    assert.equal(tx.recentBlockhash, BLOCKHASH);
    assert.equal(tx.instructions.length, 1);
    assert.equal(tx.instructions[0].programId.toBase58(), SOLSHIELD_MEMO_PROGRAM_ID);
    assert.equal(Buffer.from(tx.instructions[0].data).toString('utf8'), res.memoText);
  });

  it('resolves token vs wallet via RPC mint check and distinguishes 404 from 403/503 on fallback', async () => {
    const cgClient = {
      hasApiKey: true,
      hasSnapshots: false,
      async fetchJson(reqPath) {
        if (reqPath.includes(MINT)) {
          return { data: { data: { attributes: { symbol: 'BONK' } } }, source: 'live' };
        }
        throw new CoinGeckoError('not found', { statusCode: 404, code: 'UPSTREAM_404' });
      },
      async fetchMany(paths) {
        return paths.map(() => ({ status: 'rejected', reason: new Error('unused') }));
      }
    };

    const serviceRpcToken = createShieldService({
      cgClient,
      rpcUrl: 'https://rpc.example',
      rpcFetchImpl: async () =>
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              value: {
                owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
                data: { parsed: { type: 'mint' } }
              }
            }
          }),
          { status: 200 }
        )
    });

    const tokenResolution = await serviceRpcToken.resolveAddress(MINT, { mode: 'auto' });
    assert.equal(tokenResolution.kind, 'token');
    assert.equal(tokenResolution.resolvedBy, 'solana_rpc');

    // If RPC fails and CoinGecko returns 404 -> wallet with fallback notice
    const serviceCgFallback = createShieldService({
      cgClient,
      rpcUrl: 'https://rpc.example',
      rpcFetchImpl: async () => new Response('rate limit', { status: 429 })
    });
    const walletFallback = await serviceCgFallback.resolveAddress(ACCOUNT, { mode: 'auto' });
    assert.equal(walletFallback.kind, 'wallet');
    assert.equal(walletFallback.fallbackNotice, true);

    // If RPC fails AND CoinGecko throws 503 API_KEY_REQUIRED -> MUST throw 503, not classify as wallet!
    const keylessClient = {
      hasApiKey: false,
      hasSnapshots: false,
      async fetchJson() {
        throw new CoinGeckoError('key required', { statusCode: 503, code: 'API_KEY_REQUIRED' });
      },
      async fetchMany() {
        return [];
      }
    };
    const serviceKeyless = createShieldService({
      cgClient: keylessClient,
      rpcUrl: 'https://rpc.example',
      rpcFetchImpl: async () => {
        throw new Error('offline rpc');
      }
    });
    await assert.rejects(
      () => serviceKeyless.resolveAddress(ACCOUNT, { mode: 'auto' }),
      (err) => err.statusCode === 503 && err.code === 'API_KEY_REQUIRED'
    );
  });
});
