import * as THREE from 'three';

/**
 * Procedural, original detail textures painted on canvas at boot.
 *
 * Zero downloaded assets and zero extra installed size beyond code: the
 * 512x512 luminance detail (ground grain / rock speckle) tiles over the
 * terrain via planar world UVs and multiplies the height/slope vertex
 * palette, so close-up ground reads as textured soil/rock instead of flat
 * vertex colour while distant terrain stays exactly the approved palette.
 */
function makeFallbackTexture(size: number, seed: number): THREE.DataTexture {
  const dim = Math.min(size, 128);
  const data = new Uint8Array(dim * dim * 4);
  let state = seed >>> 0;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < dim * dim; i++) {
    const v = 190 + Math.floor(rand() * 65);
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, dim, dim);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function makeGroundDetailTexture(size = 512, seed = 1917): THREE.Texture {
  if (typeof document === 'undefined') return makeFallbackTexture(size, seed);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  // Unit tests stub a minimal canvas context; fall back to pixel data there.
  if (!ctx || typeof ctx.fillRect !== 'function') return makeFallbackTexture(size, seed);
  ctx.fillStyle = '#e9e9e9';
  ctx.fillRect(0, 0, size, size);

  let state = seed >>> 0;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };

  // Soft blotches (soil patches) — drawn wrapping-safe by painting 3x3 copies.
  for (let i = 0; i < 260; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 42;
    const shade = rand() < 0.5 ? 'rgba(196,196,196,0.16)' : 'rgba(248,248,248,0.14)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, shade);
        g.addColorStop(1, 'rgba(233,233,233,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Fine grain: individual pebbles / grass flecks.
  for (let i = 0; i < 26000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 168 + Math.floor(rand() * 88);
    ctx.fillStyle = `rgba(${v},${v},${v},${0.25 + rand() * 0.45})`;
    const s = rand() < 0.85 ? 1 + rand() * 1.6 : 2.4 + rand() * 2.2;
    ctx.fillRect(x, y, s, s * (0.6 + rand() * 0.7));
  }

  // Short strokes: dry grass / scree directionality.
  ctx.lineWidth = 1;
  for (let i = 0; i < 5200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const a = rand() * Math.PI;
    const len = 2 + rand() * 5;
    const v = 150 + Math.floor(rand() * 105);
    ctx.strokeStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
