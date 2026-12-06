import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const SCAN_DIRS = ['apps', 'packages', 'scripts', 'benchmarks', 'scientific-data'];
const SECRET_PATTERNS = [
  /AIza[0-9A-Za-z_-]{35}/g,
  /sk-[0-9A-Za-z]{20,}/g,
  /ghp_[0-9A-Za-z]{30,}/g,
  /CLOUDFLARE_API_TOKEN\s*=\s*["']?[A-Za-z0-9_-]{20,}/g,
  /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
];

async function walk(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === '.wrangler') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else if (/\.(ts|tsx|js|mjs|json|jsonc|py|yml|yaml)$/.test(e.name)) out.push(full);
  }
  return out;
}

async function main() {
  const hits = [];
  for (const d of SCAN_DIRS) {
    const files = await walk(path.join(ROOT, d));
    for (const f of files) {
      const text = await fs.readFile(f, 'utf8');
      for (const pat of SECRET_PATTERNS) {
        if (pat.test(text)) {
          hits.push(`${path.relative(ROOT, f)} matched ${pat}`);
        }
      }
    }
  }
  if (hits.length > 0) {
    console.error('Potential secret exposure detected:\n' + hits.join('\n'));
    process.exit(1);
  }
  console.log('Secret scan passed: 0 credentials or private keys found in source files.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
