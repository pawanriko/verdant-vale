// Conservative planning gate. Only Android's storage panel measures an install.
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const BUDGET = 1_000_000_000;
const root = process.cwd();

function dirBytes(dir) {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) total += dirBytes(p);
    else if (e.isFile()) total += statSync(p).size;
  }
  return total;
}

const manifestSrc = readFileSync(join(root, 'src/world/asset-manifest.ts'), 'utf8');
const entries = [...manifestSrc.matchAll(/url:\s*'([^']+)',\s*bytes:\s*(\d+)/g)];
let declared = 0;
let ok = true;
for (const [, url, bytes] of entries) {
  const declaredBytes = Number(bytes);
  declared += declaredBytes;
  const disk = join(root, 'dist', url);
  if (!existsSync(disk)) { console.error(`[asset-budget] FAIL: missing ${url}`); ok = false; continue; }
  const actual = statSync(disk).size;
  if (actual !== declaredBytes) {
    console.error(`[asset-budget] FAIL: ${url} declared=${declaredBytes} actual=${actual} (update manifest bytes)`);
    ok = false;
  }
}
const dist=dirBytes(join(root,'dist'));
if(!dist||!entries.length)throw Error('Build dist and check manifest first');
const apk=process.argv[2]?statSync(process.argv[2]).size:dist+30_000_000;
const packaged=apk+dist+120_000_000;
console.log({dist,declared,entries:entries.length,apk,estimatedApk:!process.argv[2],downloads:0,reserve:120_000_000,plannedBytes:packaged});
if (!ok) process.exit(1);
if (packaged > BUDGET) { console.error('[asset-budget] FAIL: packaged assets exceed 1GB budget'); process.exit(1); }
console.log(`[asset-budget] OK (${((packaged / BUDGET) * 100).toFixed(2)}% of budget)`);
