import { spawnSync } from 'node:child_process';

const steps = [
  ['pnpm', ['format:check']],
  ['pnpm', ['lint']],
  ['pnpm', ['typecheck']],
  ['pnpm', ['test:coverage']],
  ['pnpm', ['test:integration']],
  ['pnpm', ['test:science']],
  ['pnpm', ['build']],
  ['pnpm', ['test:performance']],
  ['pnpm', ['test:security']],
  ['pnpm', ['test:e2e']],
  ['pnpm', ['deploy:dry-run']],
];

for (const [cmd, args] of steps) {
  console.log(`\n=== Running: ${cmd} ${args.join(' ')} ===`);
  const res = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (res.status !== 0) {
    console.error(`\nFAILED at: ${cmd} ${args.join(' ')} (exit ${res.status})`);
    process.exit(res.status ?? 1);
  }
}

console.log('\nALL MANDATORY VERIFICATION GATES PASSED.');
