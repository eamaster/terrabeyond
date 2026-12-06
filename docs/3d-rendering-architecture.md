# 3D Rendering Architecture

## 1. Scientific vs Visual Coordinate Separation

- **Canonical Simulation Frame:** `J2000 Ecliptic (ECLIPJ2000)` in Astronomical Units (`AU`).
- **Three.js World Mapping:** `eclipticAuToThreeCoords` maps `(x_ecl, y_ecl, z_ecl) -> (x_ecl, z_ecl, -y_ecl)` (`det = +1`, preserving lengths and placing the North Ecliptic Pole at `+Y`).
- **Scale Modes:**
  1. `overview`: Logarithmic radial spacing `8.5 * ln(1 + 3.1 * r_AU)` preserving exact heliocentric directional unit vectors and radial ordering; Earth's Moon placed along its true geocentric unit vector outside Earth's visual sphere. Displays an explicit `Visual Scale Adjusted` disclosure badge.
  2. `relative_size`: Preserves true equatorial radius ratios relative to Earth (`Sun` capped at 25% of its true 109x ratio with explicit disclosure).
  3. `physical_distance`: Exact `1 AU = 40 scene units` with **camera-relative floating-origin subtraction** (`projectEclipticAuToScene(..., floatingOriginAu)`) to eliminate float32 GPU vertex jitter at 30–40 AU.

## 2. Performance & GPU Resource Lifecycle

- **Lazy Loading:** `ObservatoryScene.tsx` is code-split via `React.lazy`, keeping Three.js / React Three Fiber out of the initial shell (`three-engine` chunk loads on demand).
- **Zero Per-Frame React State Updates:** `simulationClock` stores mutable `epochMs`, `playing`, and `speedDaysPerSec`; `useFrame` updates Three.js `Group` and `Mesh` transforms imperatively while throttling React timeline readouts to ~5 Hz.
- **Render-on-Demand & Visibility Pause:** `frameloop` switches between `'always'` (playing), `'demand'` (paused), and `'never'` (`document.visibilityState !== 'visible'`).
- **Progressive Texture & LRU Ref-Counting:** Initial load fetches only `512x256` WebP overview maps (`178.1 KB` total) resolved through subpath-safe `resolvePublicAssetUrl`. `2048x1024` WebP textures and optional Earth 3D NASA GIBS WMS equirectangular maps load lazily on demand with in-flight request deduplication and `LruTextureBudget(4)` ref-counting (`retain` / `release` / `texture.dispose()` on eviction).
- **3D Observation Footprint Bounding Wireframes:** Georeferenced `ObservationProduct` footprints (`PDS ODE` across Mars, Moon, Mercury, Venus) project cleanly onto body-radius shells slightly above terrain elevation without warping single-disk or regional quick-look frames (`EPIC`, `Helioviewer`, `Mars Rovers`, `OPUS`, `MAST`) across spheres.
- **Radial Ring UVs:** `computeRadialRingUvs` rewrites `THREE.RingGeometry` vertex UVs radially `(r - r_inner) / (r_outer - r_inner)` so Saturn's alpha ring strip maps concentrically.
- **WebGL Context Loss & 2D Fallback:** `webglcontextlost` and unsupported WebGL contexts automatically switch to `Observatory2DFallback` (interactive SVG J2000 Ecliptic Planisphere).
