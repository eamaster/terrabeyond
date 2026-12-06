import * as THREE from 'three';
import { PRIMARY_SOLAR_SYSTEM_IDS, requireCelestialBody } from '@terrabeyond/domain';
import { LruTextureBudget } from '@terrabeyond/visualisation';
import { resolvePublicAssetUrl } from '../../services/assetUrl.js';

const textureCache = new LruTextureBudget<{ dispose: () => void; tex: THREE.Texture }>(16);
const highResCache = new LruTextureBudget<{ dispose: () => void; tex: THREE.Texture }>(4);
const inFlightLoads = new Map<string, Array<(tex: THREE.Texture) => void>>();

function getBudget(highRes: boolean) {
  return highRes ? highResCache : textureCache;
}

export function getCachedPlanetTexture(url: string, highRes: boolean): THREE.Texture | null {
  const resolvedUrl = resolvePublicAssetUrl(url);
  return getBudget(highRes).get(resolvedUrl)?.tex ?? null;
}

export function retainPlanetTexture(url: string, highRes: boolean): string {
  const resolvedUrl = resolvePublicAssetUrl(url);
  getBudget(highRes).retain(resolvedUrl);
  return resolvedUrl;
}

export function releasePlanetTexture(resolvedUrl: string, highRes: boolean): void {
  getBudget(highRes).release(resolvedUrl);
}

export function loadManagedPlanetTexture(
  url: string,
  highRes: boolean,
  onReady: (tex: THREE.Texture) => void,
): void {
  const resolvedUrl = resolvePublicAssetUrl(url);
  const budget = getBudget(highRes);
  const hit = budget.get(resolvedUrl);
  if (hit) {
    onReady(hit.tex);
    return;
  }

  const waiters = inFlightLoads.get(resolvedUrl);
  if (waiters) {
    waiters.push(onReady);
    return;
  }

  inFlightLoads.set(resolvedUrl, [onReady]);
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  loader.load(
    resolvedUrl,
    (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      budget.set(resolvedUrl, { tex, dispose: () => tex.dispose() });
      const callbacks = inFlightLoads.get(resolvedUrl) ?? [];
      inFlightLoads.delete(resolvedUrl);
      for (const cb of callbacks) cb(tex);
    },
    undefined,
    () => {
      inFlightLoads.delete(resolvedUrl);
      // Keep fallback color material if texture request fails offline
    },
  );
}

/**
 * Prewarm bundled 512px overview textures (~178 KB total across all solar bodies),
 * prioritizing the selected body first so Mars/Jupiter textures decode immediately.
 */
export function prewarmOverviewTextures(priorityBodyId?: string): void {
  const orderedIds = priorityBodyId
    ? [priorityBodyId, ...PRIMARY_SOLAR_SYSTEM_IDS.filter((id) => id !== priorityBodyId)]
    : [...PRIMARY_SOLAR_SYSTEM_IDS];

  for (const id of orderedIds) {
    const body = requireCelestialBody(id);
    loadManagedPlanetTexture(body.rendering.overviewTexturePath, false, () => {});
    if (body.rendering.ringAlphaTexturePath) {
      loadManagedPlanetTexture(body.rendering.ringAlphaTexturePath, false, () => {});
    }
  }
}
