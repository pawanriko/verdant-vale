// Builds a gltfpack-style EXT_meshopt_compression GLB from the original
// stone-lantern prop, using the meshoptimizer JS encoder (v0 streams, as
// EXT_meshopt_compression requires). Round-trip verified with the decoder.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder as ThreeDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import assert from 'node:assert/strict';

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

const srcPath = new URL('../assets/stone-lantern.glb', import.meta.url);
const buf = readFileSync(srcPath);
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8').trim());
const binOffset = 20 + jsonLen + 8;
const bin = buf.subarray(binOffset);

function streamOf(accessorIdx) {
  const acc = json.accessors[accessorIdx];
  const bv = json.bufferViews[acc.bufferView];
  return {
    bytes: new Uint8Array(bin.subarray(bv.byteOffset, bv.byteOffset + bv.byteLength)),
    count: acc.count,
    stride: acc.type === 'VEC3' ? 12 : 2,
    mode: acc.type === 'SCALAR' ? 'TRIANGLES' : 'ATTRIBUTES',
  };
}

const streams = json.accessors.map((_, i) => streamOf(i));
const encoded = streams.map(s => MeshoptEncoder.encodeGltfBuffer(s.bytes, s.count, s.stride, s.mode));

// Round-trip verify each stream decodes byte-identical.
for (let i = 0; i < streams.length; i++) {
  const decoded = new Uint8Array(streams[i].count * streams[i].stride);
  MeshoptDecoder.decodeGltfBuffer(decoded, streams[i].count, streams[i].stride, encoded[i], streams[i].mode);
  const ok = Buffer.compare(Buffer.from(decoded), Buffer.from(streams[i].bytes)) === 0;
  if (!ok) throw new Error(`meshopt round-trip mismatch on accessor ${i}`);
  console.log(`accessor ${i}: ${streams[i].bytes.length}B -> ${encoded[i].length}B (mode ${streams[i].mode}) round-trip OK`);
}

// New BIN: compressed streams back to back, 4-byte aligned.
const chunks = [];
let offset = 0;
const extensions = streams.map((s, i) => {
  while (offset % 4) { chunks.push(Buffer.from([0])); offset++; }
  const ext = { buffer: 0, byteOffset: offset, byteLength: encoded[i].length, byteStride: s.stride, mode: s.mode, count: s.count };
  chunks.push(Buffer.from(encoded[i]));
  offset += encoded[i].length;
  return ext;
});
const newBin = Buffer.concat(chunks, Math.ceil(offset / 4) * 4);

const outJson = JSON.parse(JSON.stringify(json));
outJson.extensionsUsed = [...new Set([...(outJson.extensionsUsed ?? []), 'EXT_meshopt_compression'])];
outJson.extensionsRequired = [...new Set([...(outJson.extensionsRequired ?? []), 'EXT_meshopt_compression'])];
// Views describe decoded bytes in a virtual buffer, not the compressed BIN.
outJson.buffers = [{ byteLength: offset }, {
  byteLength: json.buffers[0].byteLength,
  extensions: { EXT_meshopt_compression: { fallback: true } },
}];
outJson.accessors.forEach(({ bufferView }, i) => {
  const view = outJson.bufferViews[bufferView];
  view.buffer = 1;
  view.extensions = { EXT_meshopt_compression: extensions[i] };
});

let jsonBytes = Buffer.from(JSON.stringify(outJson), 'utf8');
while (jsonBytes.length % 4) jsonBytes = Buffer.concat([jsonBytes, Buffer.from(' ')]);

const glb = Buffer.alloc(12 + 8 + jsonBytes.length + 8 + newBin.length);
glb.writeUInt32LE(0x46546c67, 0);
glb.writeUInt32LE(2, 4);
glb.writeUInt32LE(glb.length, 8);
glb.writeUInt32LE(jsonBytes.length, 12);
glb.writeUInt32LE(0x4e4f534a, 16);
jsonBytes.copy(glb, 20);
const binHdr = 20 + jsonBytes.length;
glb.writeUInt32LE(newBin.length, binHdr);
glb.writeUInt32LE(0x004e4942, binHdr + 4);
newBin.copy(glb, binHdr + 8);

const loader = new GLTFLoader().setMeshoptDecoder(ThreeDecoder);
async function geometry(bytes) {
  const result = await loader.parseAsync(Uint8Array.from(bytes).buffer, '');
  return result.scene.getObjectByName('StoneLantern').geometry;
}
const original = await geometry(buf);
const packed = await geometry(glb);
for (const key of Object.keys(original.attributes)) {
  assert.deepEqual(packed.attributes[key].array, original.attributes[key].array);
}
assert.deepEqual(packed.index.array, original.index.array);
console.log('Three GLTFLoader: decoded attributes and indices match source');
const outPath = new URL('../public/assets/models/stone-lantern-meshopt.glb', import.meta.url);
writeFileSync(outPath, glb);
console.log(`wrote ${outPath.pathname} ${glb.length}B (original ${buf.length}B)`);
