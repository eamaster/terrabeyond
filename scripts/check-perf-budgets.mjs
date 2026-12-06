import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'apps/web/dist');
const OVERVIEW_DIR = path.join(DIST_DIR, 'textures/overview');
const REPORT_PATH = path.join(ROOT, 'docs/performance-report.md');

async function walkFiles(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walkFiles(full)));
    else out.push(full);
  }
  return out;
}

async function main() {
  const html = await fs.readFile(path.join(DIST_DIR, 'index.html'), 'utf8');
  const scriptRefs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  const preloadRefs = [
    ...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g),
  ].map((m) => m[1]);
  const linkCssRefs = [...html.matchAll(/<link[^>]+href="([^"]+\.css)"/g)].map((m) => m[1]);

  const initialJsSet = new Set([...scriptRefs, ...preloadRefs]);
  const initialAllSet = new Set([...initialJsSet, ...linkCssRefs]);

  let entryJsGzip = 0;
  let entryTotalGzip = 0;
  const entryAssets = [];

  for (const ref of initialAllSet) {
    const rawBase = process.env.VITE_BASE_PATH || '/';
    const basePrefix = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    const clean = ref.startsWith(basePrefix)
      ? ref.slice(basePrefix.length)
      : ref.replace(/^\//, '');
    const filePath = path.join(DIST_DIR, clean);
    const buf = await fs.readFile(filePath);
    const gz = zlib.gzipSync(buf).length;
    if (initialJsSet.has(ref)) entryJsGzip += gz;
    entryTotalGzip += gz;
    entryAssets.push({ ref, rawKb: buf.length / 1024, gzipKb: gz / 1024 });
  }

  const allFiles = await walkFiles(DIST_DIR);
  let maxAssetBytes = 0;
  let maxAssetFile = '';
  const lazyChunks = [];

  for (const f of allFiles) {
    const st = await fs.stat(f);
    if (st.size > maxAssetBytes) {
      maxAssetBytes = st.size;
      maxAssetFile = path.relative(DIST_DIR, f);
    }
    if (f.endsWith('.js') && f.includes(`${path.sep}assets${path.sep}`)) {
      const buf = await fs.readFile(f);
      lazyChunks.push({
        file: path.basename(f),
        rawKb: buf.length / 1024,
        gzipKb: zlib.gzipSync(buf).length / 1024,
      });
    }
  }

  const ovFiles = await walkFiles(OVERVIEW_DIR);
  let overviewBytes = 0;
  for (const f of ovFiles) {
    overviewBytes += (await fs.stat(f)).size;
  }

  const shellJsLimit = 250 * 1024;
  const shellTransferLimit = 500 * 1024;
  const overviewLimit = 3 * 1024 * 1024;
  const singleAssetLimit = 25 * 1024 * 1024;

  const pass =
    entryJsGzip <= shellJsLimit &&
    entryTotalGzip <= shellTransferLimit &&
    overviewBytes <= overviewLimit &&
    maxAssetBytes <= singleAssetLimit;

  const report = [
    '# TerraBeyond Performance & Asset Budget Report',
    '',
    `- **Measured At (UTC):** \`${new Date().toISOString()}\``,
    `- **Budget Gate Status:** ${pass ? 'PASS' : 'FAIL'}`,
    '',
    '## Initial Shell & Asset Measurements',
    '',
    '| Budget | Target | Measured | Status |',
    '| :--- | ---: | ---: | :--- |',
    `| Initial Shell JS incl. modulepreload (gzip) | <= 250.0 KB | ${(entryJsGzip / 1024).toFixed(2)} KB | ${entryJsGzip <= shellJsLimit ? 'PASS' : 'FAIL'} |`,
    `| Initial Shell Transfer (HTML/JS/CSS gzip) | <= 500.0 KB | ${(entryTotalGzip / 1024).toFixed(2)} KB | ${entryTotalGzip <= shellTransferLimit ? 'PASS' : 'FAIL'} |`,
    `| Default 3D Overview Textures | <= 3,072.0 KB | ${(overviewBytes / 1024).toFixed(2)} KB | ${overviewBytes <= overviewLimit ? 'PASS' : 'FAIL'} |`,
    `| Max Single Static Asset (Cloudflare 25 MiB cap) | <= 25,600.0 KB | ${(maxAssetBytes / 1024).toFixed(2)} KB (${maxAssetFile}) | ${maxAssetBytes <= singleAssetLimit ? 'PASS' : 'FAIL'} |`,
    '',
    '## Entry Shell Assets',
    '',
    ...entryAssets.map(
      (a) => `- \`${a.ref}\`: ${a.rawKb.toFixed(1)} KB raw / ${a.gzipKb.toFixed(2)} KB gzip`,
    ),
    '',
    '## Lazy & Split Chunks',
    '',
    ...lazyChunks
      .sort((a, b) => b.gzipKb - a.gzipKb)
      .map((c) => `- \`${c.file}\`: ${c.rawKb.toFixed(1)} KB raw / ${c.gzipKb.toFixed(2)} KB gzip`),
    '',
  ].join('\n');

  await fs.writeFile(REPORT_PATH, report, 'utf8');
  console.log(
    `Perf budgets: shellJS=${(entryJsGzip / 1024).toFixed(2)} KB gzip, shellTotal=${(entryTotalGzip / 1024).toFixed(2)} KB gzip, overviewTex=${(overviewBytes / 1024).toFixed(1)} KB (${pass ? 'PASS' : 'FAIL'})`,
  );
  if (!pass) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
