import { defineConfig, type Plugin } from 'vite';

/**
 * Ship exactly ONE copy of each offline decoder.
 *
 * three's DRACOLoader/KTX2Loader contain module-level
 * `new URL('../libs/...', import.meta.url)` references. Rolldown/Vite turn
 * those into hashed asset files in dist/assets/ (~1.9 MB of duplicates),
 * even though at runtime we always override the paths to the local public
 * copies (`/draco/`, `/assets/basis/`). Stripping those expressions here
 * (before Rolldown's native new-URL scan) removes the dead hashed copies
 * while the real, runtime-used decoders still ship from public/.
 */
const DECODER_URL_MAP: Record<string, string> = {
  '../libs/draco/draco_decoder.wasm': '/draco/draco_decoder.wasm',
  '../libs/draco/draco_wasm_wrapper.js': '/draco/draco_wasm_wrapper.js',
  '../libs/draco/draco_decoder.js': '/draco/draco_decoder.js',
  '../libs/draco/gltf/draco_wasm_wrapper.js': '/draco/draco_wasm_wrapper.js',
  '../libs/draco/gltf/draco_decoder.wasm': '/draco/draco_decoder.wasm',
  '../libs/basis/basis_transcoder.wasm': '/assets/basis/basis_transcoder.wasm',
  '../libs/basis/basis_transcoder.js': '/assets/basis/basis_transcoder.js',
};

function stripDecoderUrls(): Plugin {
  return {
    name: 'verdant-strip-decoder-urls',
    enforce: 'pre',
    transform(code: string, id: string) {
      if (!id.includes('/loaders/DRACOLoader') && !id.includes('/loaders/KTX2Loader')) return null;
      const out = code.replace(
        /new URL\(\s*'([^']+)'\s*,\s*import\.meta\.url\s*\)\.toString\(\)/g,
        (_m, p: string) => `'${DECODER_URL_MAP[p] ?? p}'`,
      );
      return out === code ? null : { code: out, map: null };
    },
  };
}

export default defineConfig({
  plugins: [stripDecoderUrls()],
});
