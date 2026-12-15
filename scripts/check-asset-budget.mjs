// Enforces the streamed-asset budget at build time (PART 2).
// Fails the build when: a manifest URL is missing on disk, a declared byte
// count drifts from the real file size, or packaged assets exceed 1 GiB.
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const BUDGET = 1024 * 1024 * 1024; // 1 GB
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
  const disk = join(root, 'public', url);
  if (!existsSync(disk)) { console.error(`[asset-budget] FAIL: missing ${url}`); ok = false; continue; }
  const actual = statSync(disk).size;
  if (actual !== declaredBytes) {
    console.error(`[asset-budget] FAIL: ${url} declared=${declaredBytes} actual=${actual} (update manifest bytes)`);
    ok = false;
  }
}
const packaged = dirBytes(join(root, 'public/assets')) + dirBytes(join(root, 'public/draco'));
console.log(`[asset-budget] declared=${(declared / 1048576).toFixed(2)}MB packaged=${(packaged / 1048576).toFixed(2)}MB budget=1024MB entries=${entries.length}`);
if (!ok) process.exit(1);
if (packaged > BUDGET) { console.error('[asset-budget] FAIL: packaged assets exceed 1GB budget'); process.exit(1); }
console.log(`[asset-budget] OK (${((packaged / BUDGET) * 100).toFixed(2)}% of budget)`);
