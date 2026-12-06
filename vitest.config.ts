import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const workspaceAliases = {
  '@terrabeyond/domain': path.join(rootDir, 'packages/domain/src/index.ts'),
  '@terrabeyond/astronomy': path.join(rootDir, 'packages/astronomy/src/index.ts'),
  '@terrabeyond/visualisation': path.join(rootDir, 'packages/visualisation/src/index.ts'),
  '@terrabeyond/providers': path.join(rootDir, 'packages/providers/src/index.ts'),
  '@terrabeyond/observation': path.join(rootDir, 'packages/observation/src/index.ts'),
  '@terrabeyond/evidence': path.join(rootDir, 'packages/evidence/src/index.ts'),
  '@terrabeyond/mission': path.join(rootDir, 'packages/mission/src/index.ts'),
  '@terrabeyond/research': path.join(rootDir, 'packages/research/src/index.ts'),
  '@terrabeyond/ui': path.join(rootDir, 'packages/ui/src/index.ts'),
};

export default defineConfig({
  resolve: {
    alias: workspaceAliases,
  },
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['packages/*/src/**/*.ts', 'apps/worker/src/app.ts'],
      exclude: ['**/*.d.ts', '**/test/**', '**/*.test.ts', 'packages/ui/**'],
      thresholds: {
        lines: 85,
        functions: 85,
        branches: 80,
        statements: 85,
      },
    },
    projects: [
      {
        resolve: { alias: workspaceAliases },
        test: {
          name: 'unit',
          include: ['packages/*/test/**/*.test.ts', 'tests/property/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        resolve: { alias: workspaceAliases },
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
        },
      },
    ],
  },
});
