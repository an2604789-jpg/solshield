export function detectBrowserWallet() {
  if (typeof window === 'undefined') return null;
  if (window.phantom?.solana?.isPhantom) {
    return { provider: window.phantom.solana, name: 'Phantom' };
  }
  if (window.solflare?.isSolflare) {
    return { provider: window.solflare, name: 'Solflare' };
  }
  if (window.solana) {
    return { provider: window.solana, name: 'Solana Wallet' };
  }
  return null;
}

export async function connectBrowserWallet() {
  const detected = detectBrowserWallet();
  if (!detected) {
    throw new Error('No Solana wallet extension found. Install Phantom or Solflare, or paste any Solana address above.');
  }
  const resp = await detected.provider.connect();
  const pk = resp?.publicKey || detected.provider.publicKey;
  if (!pk) {
    throw new Error('Wallet connection did not return a public key.');
  }
  return {
    provider: detected.provider,
    name: detected.name,
    address: pk.toBase58 ? pk.toBase58() : String(pk)
  };
}

function el(tag, className, text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function renderBlinkCard(container, { shield, walletState, onConnectWallet }) {
  container.replaceChildren();
  const card = el('div', 'card');
  const title = el('h2', 'card-title', 'Solana Action / Blink Attestation');
  const caption = el(
    'p',
    'card-caption',
    'Exposes GET /actions.json and /api/actions/shield so wallets or Blinks can stamp this safety check via SPL Memo v2.'
  );
  card.append(title, caption);

  const box = el('div', 'blink-box');
  const actionUrl = `/api/actions/shield?mint=${encodeURIComponent(shield.mint)}&tradeUsd=${encodeURIComponent(shield.tradeUsd)}`;
  let meta = null;
  try {
    const res = await fetch(actionUrl);
    if (res.ok) meta = await res.json();
  } catch {
    meta = null;
  }

  const head = el('div', 'blink-header');
  const icon = document.createElement('img');
  icon.src = '/assets/shield-icon.png';
  icon.alt = '';
  icon.className = 'blink-icon';
  const headText = el('div');
  headText.append(
    el('div', 'check-title', meta?.title || `SolShield: ${shield.symbol} — ${shield.verdict} (${shield.score}/100)`),
    el('div', 'check-detail', meta?.description || shield.headline)
  );
  head.append(icon, headText);
  box.appendChild(head);

  const statusLine = el('p', 'check-detail');
  const memoBox = el('div', 'memo-preview mono hidden');

  const btnRow = el('div', 'blink-actions');
  const stampBtn = el('button', 'btn btn-primary btn-sm', walletState.address ? 'Build & sign SPL Memo stamp' : 'Connect wallet to stamp on-chain');
  stampBtn.type = 'button';

  const previewBtn = el('button', 'btn btn-secondary btn-sm', 'Inspect unsigned Memo TX');
  previewBtn.type = 'button';

  const copyBtn = el('button', 'btn btn-secondary btn-sm', 'Copy dial.to Blink URL');
  copyBtn.type = 'button';

  btnRow.append(stampBtn, previewBtn, copyBtn);
  box.append(btnRow, statusLine, memoBox);

  async function requestMemoTx(signerAccount) {
    const res = await fetch(actionUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ account: signerAccount })
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json?.message || `Action POST failed (${res.status})`);
    }
    return json;
  }

  previewBtn.addEventListener('click', async () => {
    const demoAccount = walletState.address || '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
    statusLine.textContent = 'Building unsigned SPL Memo v2 transaction via mainnet blockhash...';
    memoBox.classList.add('hidden');
    try {
      const payload = await requestMemoTx(demoAccount);
      statusLine.textContent = payload.message;
      memoBox.textContent = `Memo UTF-8: ${payload.memoText} | Serialized base64 (${payload.transaction.length} chars)`;
      memoBox.classList.remove('hidden');
    } catch (err) {
      statusLine.textContent = `Preview failed: ${err.message}`;
    }
  });

  stampBtn.addEventListener('click', async () => {
    try {
      let current = walletState;
      if (!current.address) {
        current = await onConnectWallet();
      }
      if (!current?.address) return;
      statusLine.textContent = 'Requesting SPL Memo transaction from SolShield Action endpoint...';
      const payload = await requestMemoTx(current.address);
      memoBox.textContent = `Memo UTF-8: ${payload.memoText}`;
      memoBox.classList.remove('hidden');

      const bytes = base64ToBytes(payload.transaction);
      const detected = detectBrowserWallet();
      if (!detected?.provider?.signAndSendTransaction) {
        statusLine.textContent = 'Transaction built; active wallet does not expose signAndSendTransaction.';
        return;
      }
      statusLine.textContent = `Awaiting signature in ${detected.name}...`;
      const { Transaction } = await import('https://esm.sh/@solana/web3.js@1.98.4');
      const txObj = Transaction.from(bytes);
      const signed = await detected.provider.signAndSendTransaction(txObj);
      statusLine.textContent = `Signed! Signature: ${signed?.signature || signed}`;
    } catch (err) {
      statusLine.textContent = `Attestation halted: ${err.message}`;
    }
  });

  copyBtn.addEventListener('click', async () => {
    const absoluteAction = `${window.location.origin}${actionUrl}`;
    const blinkUrl = `https://dial.to/?action=solana-action:${encodeURIComponent(absoluteAction)}`;
    try {
      await navigator.clipboard.writeText(blinkUrl);
      statusLine.textContent = `Copied Blink URL: ${blinkUrl}`;
    } catch {
      statusLine.textContent = blinkUrl;
    }
  });

  card.appendChild(box);
  container.appendChild(card);
}
