/**
 * Resolves a bundled public asset path (e.g. "/textures/overview/mars-512.webp")
 * safely under both root "/" (Cloudflare Workers) and subpaths "/terrabeyond/" (GitHub Pages).
 */
export function resolvePublicAssetUrl(assetPath: string): string {
  if (/^https?:\/\//i.test(assetPath)) {
    return assetPath;
  }
  const base = import.meta.env.BASE_URL || '/';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = assetPath.replace(/^\/+/, '');
  return `${cleanBase}${cleanPath}`;
}
