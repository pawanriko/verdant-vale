import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export type AssetKind = 'texture' | 'ktx2' | 'gltf' | 'hdr' | 'audio' | 'binary';

export interface AssetDef {
  id: string;
  kind: AssetKind;
  url: string;
  bytes?: number;
  critical?: boolean;
  optional?: boolean;
  label?: string;
}

export interface AssetManifest {
  budgetBytes: number;
  assets: AssetDef[];
}

export interface LoadProgress {
  loadedBytes: number;
  totalBytes: number;
  loadedCount: number;
  totalCount: number;
  label: string;
  percent: number;
}

/**
 * Realism-foundation asset loader.
 * - Supports glTF/GLB, KTX2 textures, RGBE/HDR env maps, standard textures, audio, binary.
 * - Loads in explicit groups/chunks so the boot screen can show real progress.
 * - Missing optional assets never fail boot (procedural fallback remains).
 */
export class AssetLoader {
  readonly manifest: AssetManifest;
  private readonly texture = new THREE.TextureLoader();
  private readonly gltf = new GLTFLoader();
  private readonly rgbe = new RGBELoader();
  private readonly ktx2: KTX2Loader;
  private readonly audio = new THREE.AudioLoader();
  private readonly cache = new Map<string, unknown>();
  private readonly maxAnisotropy: number;
  private loadedBytes = 0;
  private loadedCount = 0;

  constructor(manifest: AssetManifest, renderer?: THREE.WebGLRenderer) {
    this.manifest = manifest;
    const draco = new DRACOLoader();
    // Local decoder (public/draco/, copied from three examples) so glTF loading
    // works fully offline / in the Android WebView with no CDN dependency.
    draco.setDecoderPath('/draco/');
    this.gltf.setDRACOLoader(draco);
    // meshoptimizer (gltfpack) compressed geometry support.
    this.gltf.setMeshoptDecoder(MeshoptDecoder);
    this.ktx2 = new KTX2Loader();
    this.ktx2.setTranscoderPath('/assets/basis/');
    if (renderer) this.ktx2.detectSupport(renderer);
    // Cap at 8 here; main.ts retunes the terrain detail set per quality tier.
    this.maxAnisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  }

  getTexture(id: string): THREE.Texture | null { return (this.cache.get(id) as THREE.Texture) ?? null; }
  getGLTF(id: string): import('three/examples/jsm/loaders/GLTFLoader.js').GLTF | null {
    return (this.cache.get(id) as import('three/examples/jsm/loaders/GLTFLoader.js').GLTF) ?? null;
  }
  getHDR(id: string): THREE.DataTexture | null { return (this.cache.get(id) as THREE.DataTexture) ?? null; }
  getAudio(id: string): AudioBuffer | null { return (this.cache.get(id) as AudioBuffer) ?? null; }
  getBuffer(id: string): ArrayBuffer | null { return (this.cache.get(id) as ArrayBuffer) ?? null; }

  /** Load a named chunk of assets. Progress is reported before/after each asset. */
  async loadGroup(ids: string[], onProgress?: (p: LoadProgress) => void): Promise<void> {
    const defs = ids
      .map((id) => this.manifest.assets.find((a) => a.id === id))
      .filter((a): a is AssetDef => !!a);
    const totalBytes = defs.reduce((s, a) => s + (a.bytes ?? 1), 0) || defs.length;
    const totalCount = defs.length;
    let groupLoaded = 0;
    let groupBytes = 0;
    for (const def of defs) {
      const label = def.label ?? def.id;
      onProgress?.(this.progress(groupBytes, totalBytes, this.loadedCount, this.loadedCount + (totalCount - groupLoaded), label));
      try {
        this.cache.set(def.id, await this.loadOne(def));
      } catch (err) {
        if (!def.optional) console.warn('[assets] failed', def.url, err);
      }
      this.loadedCount++;
      groupLoaded++;
      const bytes = def.bytes ?? 1;
      this.loadedBytes += bytes;
      groupBytes += bytes;
      onProgress?.(this.progress(groupBytes, totalBytes, this.loadedCount, this.loadedCount + (totalCount - groupLoaded), label));
    }
  }

  dispose(): void {
    this.ktx2.dispose();
  }

  private progress(groupBytes: number, groupTotal: number, loadedCount: number, totalCount: number, label: string): LoadProgress {
    const percent = groupTotal > 0 ? Math.max(0, Math.min(1, groupBytes / groupTotal)) : 1;
    return { loadedBytes: this.loadedBytes + groupBytes, totalBytes: this.loadedBytes + groupTotal, loadedCount, totalCount, label, percent };
  }

  private async loadOne(def: AssetDef): Promise<unknown> {
    switch (def.kind) {
      case 'texture': {
        const t = await this.texture.loadAsync(def.url);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = this.maxAnisotropy;
        return t;
      }
      case 'ktx2': return await this.ktx2.loadAsync(def.url);
      case 'gltf': return await this.gltf.loadAsync(def.url);
      case 'hdr': return await this.rgbe.loadAsync(def.url);
      case 'audio': return await this.audio.loadAsync(def.url);
      case 'binary': {
        const res = await fetch(def.url);
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${def.url}`);
        return await res.arrayBuffer();
      }
    }
  }
}
