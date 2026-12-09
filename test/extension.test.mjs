import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT_DIR = path.join(ROOT_DIR, 'extension');

describe('Chrome Manifest V3 extension packaging & safety', () => {
  it('ships valid MV3 manifest with existing scripts/assets and zero secret keys', () => {
    const manifestPath = path.join(EXT_DIR, 'manifest.json');
    assert.ok(fs.existsSync(manifestPath), 'extension/manifest.json must exist');

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.manifest_version, 3);
    assert.ok(manifest.background?.service_worker);
    assert.ok(manifest.action?.default_popup);
    assert.ok(manifest.icons?.['128']);
    assert.ok(Array.isArray(manifest.content_scripts) && manifest.content_scripts.length >= 1);

    const requiredFiles = [
      manifest.background.service_worker,
      manifest.action.default_popup,
      manifest.icons['128'],
      ...manifest.content_scripts.flatMap((cs) => cs.js || []),
      'popup.js'
    ];

    for (const rel of requiredFiles) {
      assert.ok(fs.existsSync(path.join(EXT_DIR, rel)), `Missing extension file: ${rel}`);
    }

    const allExtFiles = fs.readdirSync(EXT_DIR);
    for (const file of allExtFiles) {
      if (!file.endsWith('.js') && !file.endsWith('.json') && !file.endsWith('.html')) continue;
      const content = fs.readFileSync(path.join(EXT_DIR, file), 'utf8');
      assert.equal(content.includes('COINGECKO_API_KEY'), false, `${file} must not reference COINGECKO_API_KEY`);
      assert.equal(/CG-[A-Za-z0-9]{10,}/.test(content), false, `${file} must not contain any CoinGecko API key`);
    }
  });
});
