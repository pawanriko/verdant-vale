// node scripts/make-terrain-normal.mjs <path-to-basisu>
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const size = 256;
const heights = new Float32Array(size * size);
const index = (x, y) => ((y + size) % size) * size + (x + size) % size;
let seed = 20261313;
function random() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 2 ** 32;
}

// Integer wave vectors keep height and derivatives periodic on both axes.
for (let band = 4; band <= 64; band *= 2) {
  for (let i = 0; i < 24; i++) {
    const angle = random() * Math.PI * 2;
    const frequency = band * (1 + random() * 0.5);
    const kx = Math.round(Math.cos(angle) * frequency);
    const ky = Math.round(Math.sin(angle) * frequency);
    const phase = random() * Math.PI * 2;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      heights[index(x, y)] += Math.sin((kx * x + ky * y) * 2 * Math.PI / size + phase) / band;
    }
  }
}

// Top-origin uncompressed BGR TGA; KTX2 uploads with flipY=false.
const image = Buffer.alloc(18 + size * size * 3);
image[2] = 2;
image.writeUInt16LE(size, 12);
image.writeUInt16LE(size, 14);
image[16] = 24;
image[17] = 32;
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const dx = heights[index(x - 1, y)] - heights[index(x + 1, y)];
  const dy = heights[index(x, y - 1)] - heights[index(x, y + 1)];
  const scale = 127.5 / Math.hypot(dx, dy, 1);
  const offset = 18 + index(x, y) * 3;
  image[offset] = Math.round(127.5 + scale);
  image[offset + 1] = Math.round(127.5 + dy * scale);
  image[offset + 2] = Math.round(127.5 + dx * scale);
}

const scratch = mkdtempSync(join(tmpdir(), 'vale-normal-'));
const output = fileURLToPath(new URL('../public/assets/textures/terrain-normal.ktx2', import.meta.url));
const basis = process.argv[2] ?? 'basisu';
try {
  const input = join(scratch, 'terrain.tga');
  writeFileSync(input, image);
  execFileSync(basis, ['-file', input, '-output_file', output, '-ktx2', '-uastc',
    '-normal_map', '-mipmap', '-mip_renorm', '-linear'], { stdio: 'inherit' });
  execFileSync(basis, ['-validate', '-file', output]);
  console.log('Basis validation passed:', output);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
