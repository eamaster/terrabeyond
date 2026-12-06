"""Prepare verified planetary WebP textures and generate assets/manifest.json.

Sources:
- Solar System Scope equirectangular maps (CC BY 4.0) hosted on Wikimedia Commons
- NASA / JHUAPL / SwRI New Horizons Pluto mosaic (Public Domain) hosted on Wikimedia Commons

Generates:
- apps/web/public/textures/overview/<name>-512.webp  (512x256, initial 3D overview budget < 500 KB total)
- apps/web/public/textures/high/<name>-2048.webp     (2048x1024, loaded lazily on planet focus)
- assets/manifest.json                               (SHA-256 hashes, dimensions, license, attribution)
"""

from __future__ import annotations

import hashlib
import json
import pathlib
import time
import urllib.request
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / '.cache' / 'raw-textures'
OUT_OVERVIEW = ROOT / 'apps' / 'web' / 'public' / 'textures' / 'overview'
OUT_HIGH = ROOT / 'apps' / 'web' / 'public' / 'textures' / 'high'
MANIFEST_PATH = ROOT / 'assets' / 'manifest.json'

USER_AGENT = 'TerraBeyond/1.0 (https://github.com/terrabeyond/terrabeyond; planetary-observatory-assets)'

ASSETS = [
    {
        'id': 'sun',
        'bodyId': 'sun',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/c/cb/Solarsystemscope_texture_2k_sun.jpg',
        'creator': 'Solar System Scope (INOVE), derived from NASA SDO imagery',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA SDO (CC BY 4.0)',
        'imageType': 'enhanced_colour_mosaic',
        'projection': 'equirectangular',
        'isRing': False,
    },
    {
        'id': 'mercury',
        'bodyId': 'mercury',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/9/92/Solarsystemscope_texture_2k_mercury.jpg',
        'creator': 'Solar System Scope (INOVE), derived from NASA MESSENGER global mosaic',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA MESSENGER (CC BY 4.0)',
        'imageType': 'albedo_mosaic',
        'projection': 'equirectangular',
        'isRing': False,
    },
    {
        'id': 'venus-atmosphere',
        'bodyId': 'venus',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/6/63/Solarsystemscope_texture_2k_venus_atmosphere.jpg',
        'creator': 'Solar System Scope (INOVE), derived from NASA Pioneer/Magellan/JAXA Akatsuki',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA / JAXA (CC BY 4.0)',
        'imageType': 'enhanced_colour_mosaic',
        'projection': 'equirectangular',
        'isRing': False,
    },
    {
        'id': 'venus-surface',
        'bodyId': 'venus',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/4/40/Solarsystemscope_texture_2k_venus_surface.jpg',
        'creator': 'Solar System Scope (INOVE), derived from NASA Magellan S-band SAR mosaic',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA Magellan Radar (CC BY 4.0)',
        'imageType': 'radar_false_colour',
        'projection': 'equirectangular',
        'isRing': False,
    },
    {
        'id': 'earth-daymap',
        'bodyId': 'earth',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/c/c3/Solarsystemscope_texture_2k_earth_daymap.jpg',
        'creator': 'Solar System Scope (INOVE), derived from NASA Blue Marble / MODIS',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA Visible Earth (CC BY 4.0)',
        'imageType': 'true_colour_composite',
        'projection': 'equirectangular',
        'isRing': False,
    },
    {
        'id': 'moon',
        'bodyId': 'moon',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/2/26/Solarsystemscope_texture_2k_moon.jpg',
        'creator': 'Solar System Scope (INOVE), derived from NASA LRO LROC/LOLA data',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA LRO (CC BY 4.0)',
        'imageType': 'albedo_mosaic',
        'projection': 'equirectangular',
        'isRing': False,
    },
    {
        'id': 'mars',
        'bodyId': 'mars',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/4/46/Solarsystemscope_texture_2k_mars.jpg',
        'creator': 'Solar System Scope (INOVE), derived from NASA Viking/MGS/MRO data',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA Viking & MRO (CC BY 4.0)',
        'imageType': 'enhanced_colour_mosaic',
        'projection': 'equirectangular',
        'isRing': False,
    },
    {
        'id': 'jupiter',
        'bodyId': 'jupiter',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/b/be/Solarsystemscope_texture_2k_jupiter.jpg',
        'creator': 'Solar System Scope (INOVE), derived from NASA Cassini/Hubble data',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA Cassini & HST (CC BY 4.0)',
        'imageType': 'true_colour_composite',
        'projection': 'equirectangular',
        'isRing': False,
    },
    {
        'id': 'saturn',
        'bodyId': 'saturn',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/e/ea/Solarsystemscope_texture_2k_saturn.jpg',
        'creator': 'Solar System Scope (INOVE), derived from NASA Cassini imagery',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA Cassini (CC BY 4.0)',
        'imageType': 'true_colour_composite',
        'projection': 'equirectangular',
        'isRing': False,
    },
    {
        'id': 'saturn-ring-alpha',
        'bodyId': 'saturn',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/7/7d/Solarsystemscope_texture_2k_saturn_ring_alpha.png',
        'creator': 'Solar System Scope (INOVE), derived from NASA Cassini ring occultations',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA Cassini (CC BY 4.0)',
        'imageType': 'true_colour_composite',
        'projection': 'radial_strip',
        'isRing': True,
    },
    {
        'id': 'uranus',
        'bodyId': 'uranus',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/9/95/Solarsystemscope_texture_2k_uranus.jpg',
        'creator': 'Solar System Scope (INOVE), derived from NASA Voyager 2 / HST imagery',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA Voyager 2 (CC BY 4.0)',
        'imageType': 'enhanced_colour_mosaic',
        'projection': 'equirectangular',
        'isRing': False,
    },
    {
        'id': 'neptune',
        'bodyId': 'neptune',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/1/1e/Solarsystemscope_texture_2k_neptune.jpg',
        'creator': 'Solar System Scope (INOVE), derived from NASA Voyager 2 / HST imagery',
        'license': 'CC BY 4.0',
        'attribution': 'Solar System Scope / NASA Voyager 2 (CC BY 4.0)',
        'imageType': 'enhanced_colour_mosaic',
        'projection': 'equirectangular',
        'isRing': False,
    },
    {
        'id': 'pluto',
        'bodyId': 'pluto',
        'url': 'https://upload.wikimedia.org/wikipedia/commons/a/ad/Pluto_color_mapmosaic.jpg',
        'creator': 'NASA / JHUAPL / SwRI New Horizons LORRI+MVIC team',
        'license': 'Public Domain',
        'attribution': 'NASA / JHUAPL / SwRI (Public Domain)',
        'imageType': 'true_colour_composite',
        'projection': 'equirectangular',
        'isRing': False,
    },
]


def download_with_cache(url: str, dest: pathlib.Path) -> pathlib.Path:
    if dest.exists() and dest.stat().st_size > 1024:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = resp.read()
            dest.write_bytes(data)
            time.sleep(0.35)
            return dest
        except Exception:
            if attempt == 2:
                raise
            time.sleep(1.5 * (attempt + 1))
    return dest


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    h.update(path.read_bytes())
    return h.hexdigest()


def main() -> None:
    OUT_OVERVIEW.mkdir(parents=True, exist_ok=True)
    OUT_HIGH.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)

    manifest_entries = []
    overview_total = 0

    for item in ASSETS:
        ext = '.png' if item['url'].lower().endswith('.png') else '.jpg'
        raw_path = CACHE_DIR / f"{item['id']}{ext}"
        download_with_cache(item['url'], raw_path)

        with Image.open(raw_path) as img:
            mode = 'RGBA' if item['isRing'] else 'RGB'
            src = img.convert(mode)
            if item['isRing']:
                ov_size = (512, 32)
                hi_size = (2048, 128)
            else:
                ov_size = (512, 256)
                hi_size = (2048, 1024)

            ov_img = src.resize(ov_size, Image.Resampling.LANCZOS)
            hi_img = src.resize(hi_size, Image.Resampling.LANCZOS)

            ov_path = OUT_OVERVIEW / f"{item['id']}-512.webp"
            hi_path = OUT_HIGH / f"{item['id']}-2048.webp"

            ov_img.save(ov_path, format='WEBP', quality=82, method=6)
            hi_img.save(hi_path, format='WEBP', quality=85, method=6)

            ov_bytes = ov_path.stat().st_size
            hi_bytes = hi_path.stat().st_size
            overview_total += ov_bytes

            manifest_entries.append(
                {
                    'id': item['id'],
                    'bodyId': item['bodyId'],
                    'sourceUrl': item['url'],
                    'creator': item['creator'],
                    'license': item['license'],
                    'attribution': item['attribution'],
                    'projection': item['projection'],
                    'imageType': item['imageType'],
                    'processingInfo': 'Resized via Lanczos and encoded to WebP for progressive loading; decorative visual map only.',
                    'version': '1.0.0',
                    'overview': {
                        'publicPath': f"/textures/overview/{item['id']}-512.webp",
                        'resolution': f"{ov_size[0]}x{ov_size[1]}",
                        'bytes': ov_bytes,
                        'sha256': sha256_file(ov_path),
                    },
                    'high': {
                        'publicPath': f"/textures/high/{item['id']}-2048.webp",
                        'resolution': f"{hi_size[0]}x{hi_size[1]}",
                        'bytes': hi_bytes,
                        'sha256': sha256_file(hi_path),
                    },
                }
            )
            print(
                f"Prepared {item['id']}: overview={ov_bytes/1024:.1f} KB, high={hi_bytes/1024:.1f} KB"
            )

    manifest = {
        'schemaVersion': '1.0.0',
        'generatedAtUtc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'overviewTotalBytes': overview_total,
        'assets': manifest_entries,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(f"Total overview textures: {overview_total/1024:.1f} KB; wrote {MANIFEST_PATH}")


if __name__ == '__main__':
    main()
