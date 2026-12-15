// Builds a gltfpack-style EXT_meshopt_compression GLB from the original
// stone-lantern prop, using the meshoptimizer JS encoder (v0 streams, as
// EXT_meshopt_compression requires). Round-trip verified with the decoder.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { MeshoptDecoder } from 'meshoptimizer/decoder';

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

const srcPath = new URL('../public/assets/models/stone-lantern.glb', import.meta.url);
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
    modeNum: acc.type === 'SCALAR' ? 1 : 0,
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
  const ext = { buffer: 0, byteOffset: offset, byteLength: encoded[i].length, byteStride: s.stride, mode: s.modeNum, count: s.count };
  chunks.push(Buffer.from(encoded[i]));
  offset += encoded[i].length;
  return ext;
});
const newBin = Buffer.concat(chunks);

const outJson = JSON.parse(JSON.stringify(json));
outJson.extensionsUsed = [...new Set([...(outJson.extensionsUsed ?? []), 'EXT_meshopt_compression'])];
outJson.extensionsRequired = [...new Set([...(outJson.extensionsRequired ?? []), 'EXT_meshopt_compression'])];
outJson.buffers = [{ byteLength: newBin.length }];
outJson.bufferViews = streams.map((s, i) => ({
  buffer: 0,
  byteOffset: extensions[i].byteOffset,
  byteLength: extensions[i].byteLength,
  extensions: { EXT_meshopt_compression: extensions[i] },
}));
outJson.extensions = { EXT_meshopt_compression: {} };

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

const outPath = new URL('../public/assets/models/stone-lantern-meshopt.glb', import.meta.url);
writeFileSync(outPath, glb);
console.log(`wrote ${outPath.pathname} ${glb.length}B (original ${buf.length}B)`);
