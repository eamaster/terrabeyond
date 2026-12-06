import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const rawBase = process.env.VITE_BASE_PATH || '/';
const basePath = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
const threeClockCompatPath = path.resolve(__dirname, 'src/services/threeClockCompat.ts');

function threeTimerClockCompatPlugin(): Plugin {
  return {
    name: 'terrabeyond-three-timer-clock-compat',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source !== 'three') return null;
      if (importer && importer.replace(/\\/g, '/').endsWith('src/services/threeClockCompat.ts')) {
        return null;
      }
      return threeClockCompatPath;
    },
  };
}

export default defineConfig(({ isPreview }) => ({
  base: basePath,
  plugins: [
    threeTimerClockCompatPlugin(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: [
        'icons/icon.svg',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'textures/overview/*.webp',
      ],
      manifest: {
        name: 'TerraBeyond — 3D Solar System Observatory',
        short_name: 'TerraBeyond',
        description:
          'Open-source 3D solar system observatory and planetary scientific intelligence platform.',
        theme_color: '#060a14',
        background_color: '#060a14',
        display: 'standalone',
        start_url: basePath,
        scope: basePath,
        icons: [
          {
            src: `${basePath}icons/icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: `${basePath}icons/icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: `${basePath}icons/icon.svg`,
            sizes: 'any',
            type: 'image/svg+xml',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}', 'textures/overview/*.webp'],
        // High-res 2048px textures are NOT auto-precached; cached on demand or explicit offline download
        globIgnores: ['**/textures/high/**'],
        runtimeCaching: [
          {
            urlPattern: /\/textures\/high\/.*\.webp$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'terrabeyond-high-textures-v1',
              expiration: {
                maxEntries: 16,
                maxAgeSeconds: 30 * 24 * 60 * 60,
              },
            },
          },
          {
            // NetworkFirst ensures fresh API responses are tried first and stale offline fallback is labeled
            urlPattern:
              /\/api\/v1\/(providers|layers|datasets\/search|observations\/|space-weather\/summary)/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'terrabeyond-api-meta-v2',
              networkTimeoutSeconds: 5,
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 6 * 60 * 60,
              },
            },
          },
        ],
      },
    }),
  ],
  ...(!isPreview
    ? {
        server: {
          host: '127.0.0.1',
          port: 5173,
          proxy: {
            '/api': {
              target: 'http://127.0.0.1:8787',
              changeOrigin: true,
            },
          },
        },
      }
    : {}),
  resolve: {
    alias: {
      '@terrabeyond/domain': path.join(rootDir, 'packages/domain/src/index.ts'),
      '@terrabeyond/astronomy': path.join(rootDir, 'packages/astronomy/src/index.ts'),
      '@terrabeyond/visualisation': path.join(rootDir, 'packages/visualisation/src/index.ts'),
      '@terrabeyond/providers': path.join(rootDir, 'packages/providers/src/index.ts'),
      '@terrabeyond/observation': path.join(rootDir, 'packages/observation/src/index.ts'),
      '@terrabeyond/evidence': path.join(rootDir, 'packages/evidence/src/index.ts'),
      '@terrabeyond/mission': path.join(rootDir, 'packages/mission/src/index.ts'),
      '@terrabeyond/research': path.join(rootDir, 'packages/research/src/index.ts'),
      '@terrabeyond/ui': path.join(rootDir, 'packages/ui/src/index.ts'),
    },
  },
  optimizeDeps: {
    exclude: ['@react-three/fiber', '@react-three/drei'],
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    modulePreload: {
      resolveDependencies: (_filename, deps) =>
        deps.filter((d) => !d.includes('three-engine') && !d.includes('openlayers-map')),
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/three') ||
            id.includes('@react-three') ||
            id.includes('threeClockCompat')
          ) {
            return 'three-engine';
          }
          if (id.includes('node_modules/ol')) {
            return 'openlayers-map';
          }
          if (id.includes('node_modules/astronomy-engine')) {
            return 'astronomy-core';
          }
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
}));
