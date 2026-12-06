/**
 * Controlled sequential JPL Horizons reference fetcher (build/benchmark-time only).
 * Obeys JPL SSD Fair Use Policy:
 * - Never run concurrently (1 request at a time with >= 1.2 s pause)
 * - Identifies client via explicit User-Agent header
 * - Stores static verified DE441 state vectors for offline scientific benchmarking
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '../benchmarks/fixtures/jpl-horizons-de441.json');

const TARGETS = [
  { bodyId: 'mercury', command: '199', label: 'Mercury (199)' },
  { bodyId: 'venus', command: '299', label: 'Venus (299)' },
  { bodyId: 'earth', command: '399', label: 'Earth (399)' },
  { bodyId: 'moon', command: '301', label: 'Moon (301)' },
  { bodyId: 'mars', command: '499', label: 'Mars (499)' },
  { bodyId: 'jupiter', command: '599', fallback: '5', label: 'Jupiter (599/5)' },
  { bodyId: 'saturn', command: '699', fallback: '6', label: 'Saturn (699/6)' },
  { bodyId: 'uranus', command: '799', fallback: '7', label: 'Uranus (799/7)' },
  { bodyId: 'neptune', command: '899', fallback: '8', label: 'Neptune (899/8)' },
  { bodyId: 'pluto', command: '999', fallback: '9', label: 'Pluto (999/9)' },
];

const EPOCHS = [
  '2000-01-01T12:00:00Z',
  '2020-07-30T00:00:00Z',
  '2025-01-01T00:00:00Z',
  '2033-05-01T00:00:00Z',
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function addOneDay(iso) {
  const d = new Date(Date.parse(iso) + 86_400_000);
  return d.toISOString().slice(0, 19);
}

function parseHorizonsVectors(text) {
  const soeIdx = text.indexOf('$$SOE');
  const eoeIdx = text.indexOf('$$EOE');
  if (soeIdx === -1 || eoeIdx === -1) {
    throw new Error('Missing $$SOE/$$EOE markers in Horizons response');
  }
  const block = text.slice(soeIdx + 5, eoeIdx);
  const xMatch = block.match(
    /X\s*=\s*([+-]?\d+\.\d+E[+-]?\d+)\s+Y\s*=\s*([+-]?\d+\.\d+E[+-]?\d+)\s+Z\s*=\s*([+-]?\d+\.\d+E[+-]?\d+)/,
  );
  const vMatch = block.match(
    /VX\s*=\s*([+-]?\d+\.\d+E[+-]?\d+)\s+VY\s*=\s*([+-]?\d+\.\d+E[+-]?\d+)\s+VZ\s*=\s*([+-]?\d+\.\d+E[+-]?\d+)/,
  );
  if (!xMatch || !vMatch) {
    throw new Error(`Could not parse XYZ/VXVYVZ in Horizons block:\n${block}`);
  }
  return {
    positionEqjAu: {
      x: Number(xMatch[1]),
      y: Number(xMatch[2]),
      z: Number(xMatch[3]),
    },
    velocityEqjAuPerDay: {
      x: Number(vMatch[1]),
      y: Number(vMatch[2]),
      z: Number(vMatch[3]),
    },
  };
}

async function queryHorizons(command, epochIso) {
  const start = epochIso.slice(0, 19);
  const stop = addOneDay(epochIso);
  const params = new URLSearchParams({
    format: 'json',
    COMMAND: `'${command}'`,
    OBJ_DATA: "'NO'",
    MAKE_EPHEM: "'YES'",
    EPHEM_TYPE: "'VECTORS'",
    CENTER: "'500@10'",
    REF_PLANE: "'FRAME'",
    OUT_UNITS: "'AU-D'",
    START_TIME: `'${start}'`,
    STOP_TIME: `'${stop}'`,
    STEP_SIZE: "'1d'",
  });
  const url = `https://ssd.jpl.nasa.gov/api/horizons.api?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'TerraBeyond/1.0 (https://github.com/terrabeyond/terrabeyond; benchmark-fixture)',
    },
  });
  if (!res.ok) {
    throw new Error(`Horizons HTTP ${res.status}`);
  }
  const json = await res.json();
  if (!json.result || typeof json.result !== 'string') {
    throw new Error('Unexpected Horizons JSON structure');
  }
  return {
    apiVersion: json.signature?.version ?? 'unknown',
    resultText: json.result,
  };
}

async function main() {
  const records = [];
  for (const target of TARGETS) {
    for (const epoch of EPOCHS) {
      let commandUsed = target.command;
      let raw;
      try {
        raw = await queryHorizons(commandUsed, epoch);
        if (!raw.resultText.includes('$$SOE') && target.fallback) {
          await sleep(1200);
          commandUsed = target.fallback;
          raw = await queryHorizons(commandUsed, epoch);
        }
      } catch (err) {
        if (target.fallback) {
          await sleep(1200);
          commandUsed = target.fallback;
          raw = await queryHorizons(commandUsed, epoch);
        } else {
          throw err;
        }
      }
      const vec = parseHorizonsVectors(raw.resultText);
      const sourceMatch = raw.resultText.match(/\{source:\s*([^}]+)\}/);
      records.push({
        bodyId: target.bodyId,
        horizonsCommand: commandUsed,
        ephemerisSource: sourceMatch ? sourceMatch[1].trim() : 'DE441',
        epochUtc: epoch,
        timeScaleNote: 'Horizons START_TIME defaults to TDB when querying VECTORS',
        referenceFrame: 'ICRF/J2000 Equatorial (FRAME), Center=Sun (500@10)',
        ...vec,
      });
      console.log(`Fetched ${target.bodyId} (${commandUsed}) @ ${epoch}`);
      await sleep(1200);
    }
  }

  const payload = {
    schemaVersion: '1.0.0',
    source: 'NASA/JPL Horizons API (DE441)',
    sourceUrl: 'https://ssd.jpl.nasa.gov/horizons/',
    retrievedAtUtc: new Date().toISOString(),
    attribution: 'NASA Jet Propulsion Laboratory Solar System Dynamics Group',
    license: 'Public Domain (U.S. Government); governed by SSD API Fair Use Policy',
    records,
  };

  await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });
  await fs.writeFile(OUT_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${records.length} reference vectors to ${OUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
