# UI/UX Specification

## 1. Information Architecture (4 Principal Sections)

1. **Observe** (`/`, `?tab=observe`): Full-viewport interactive 3D Solar System (with `3D | 2D` switch), compact celestial selector bar (`Sun` through `Pluto`), collapsible contextual scientific inspector, and simulation timeline (`Play/Pause`, `Now`, UTC date picker, speed multiplier, scale mode, orbit/label toggles, fullscreen).
2. **Discover** (`/`, `?tab=discover`): Observation-to-Discovery assessment, Next Best Observation recommendation card, 4-profile weight sensitivity sliders, lazy-loaded OpenLayers equirectangular planetary map with non-colour-only Knowledge-Gap legend (`●`, `◆`, `▲`, `✕`, `?`), and Web Worker Planetary Change Detection.
3. **Explore** (`/`, `?tab=explore`): Interplanetary Travel Lab (`Departure`, `Destination`, `Departure Epoch`, `Mission Class` gated by body capabilities, `TOF`, `Isp`, `Dry Mass`, `Crew`), embedded 3D/2D trajectory arc, NASA BVAD consumables, Planetary Resource Intelligence, and interactive Mission Evidence Graph.
4. **Research** (`/`, `?tab=research`): Active research question editor, Comparative Planetary Laboratory with true-ratio diameter visualiser, live/offline scientific dataset search, local IndexedDB research notes, offline 2K texture cache controls, and JSON/CSV/Markdown/Manifest exports.

## 2. Visual System & Responsive Breakpoints

- **Themes:** Dark Observatory (`#060a14` canvas/surface, `#38bdf8` cyan interactive accents, `#f59e0b` amber uncertainty notices) and Light Observatory (`#f8fafc` surface, `#0284c7` cyan accents), persisted in `localStorage`.
- **Responsive Design:** Verified across `320px`, `360px`, `390px`, `430px`, `768px`, `1024px`, `1280px`, `1366px` (`768` & `620` short viewport), `1440px`, and `1920px`. Desktop (`>= 1024px`) places the inspector alongside the 3D scene; mobile/tablet (`< 1024px`) places the scene prominently above a scrollable inspector with a fixed 4-tab bottom navigation bar.
- **Accessibility (WCAG 2.2 AA):** Keyboard-focusable controls with visible focus rings, `prefers-reduced-motion` transition disabling and instant camera snaps, non-colour-only status indicators, and `@axe-core/playwright` verification on all four sections.
