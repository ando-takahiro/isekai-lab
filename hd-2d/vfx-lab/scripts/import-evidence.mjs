import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

// Import only the lab's explicit browser export, never arbitrary page state.
const source = process.argv[2];
const round = process.argv[3] ?? 'round-001';
if (!source || !/^round-\d{3}$/.test(round)) throw new Error('usage: node scripts/import-evidence.mjs EXPORT.json [round-001]');
const lab = resolve(import.meta.dirname, '..');
const output = resolve(lab, 'results', round);
const thumbnails = resolve(lab, 'results', 'thumbnails');
const evidence = JSON.parse(await readFile(source, 'utf8'));
if (!Array.isArray(evidence.entries) || evidence.entries.length !== 16) throw new Error('expected 16 experiment entries');
const seen = new Set();
await mkdir(output, { recursive: true });
await mkdir(thumbnails, { recursive: true });
const sha = (b) => createHash('sha256').update(b).digest('hex');
async function savePng(data, name, thumbnail = false) {
  if (typeof data !== 'string' || !data.startsWith('data:image/png;base64,')) throw new Error(`invalid PNG: ${name}`);
  const bytes = Buffer.from(data.slice('data:image/png;base64,'.length), 'base64');
  if (!bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new Error(`invalid PNG signature: ${name}`);
  const file = `${name}.png`;
  await writeFile(resolve(output, file), bytes);
  if (thumbnail) await writeFile(resolve(thumbnails, file), bytes);
  return { file, sha256: sha(bytes), bytes: bytes.length };
}
for (const entry of evidence.entries) {
  if (typeof entry.id !== 'string' || !/^[a-z]+-[a-z]+$/.test(entry.id) || seen.has(entry.id)) throw new Error('invalid/duplicate entry id');
  seen.add(entry.id);
  if (!Array.isArray(entry.phases) || entry.phases.length < 3) throw new Error(`missing phases: ${entry.id}`);
  for (const [i, phase] of entry.phases.entries()) {
    const capture = await savePng(phase.png, `${entry.id}-phase-${i}`);
    delete phase.png;
    Object.assign(phase, capture);
  }
  if (entry.sidePng) { entry.sideCapture = await savePng(entry.sidePng, `${entry.id}-side`); delete entry.sidePng; }
  if (entry.peakSidePng) { entry.peakSideCapture = await savePng(entry.peakSidePng, `${entry.id}-peak-side`); delete entry.peakSidePng; }
  if (entry.motionSamples) {
    if (!Array.isArray(entry.motionSamples) || entry.motionSamples.length > 32) throw new Error(`invalid motion samples: ${entry.id}`);
    for (const [i, sample] of entry.motionSamples.entries()) {
      if (!Number.isFinite(sample.time) || sample.time < 0 || sample.time > 3) throw new Error(`invalid motion time: ${entry.id}`);
      const capture = await savePng(sample.png, `${entry.id}-motion-${i}`);
      delete sample.png;
      Object.assign(sample, capture);
    }
  }
  const peak = entry.thumbnail ?? entry.peakPng;
  if (peak) {
    entry.thumbnailCapture = { ...await savePng(peak, entry.id, true), ...(Number.isFinite(entry.peakTime) ? { phase: entry.peakTime } : {}) };
    delete entry.thumbnail; delete entry.peakPng;
  } else {
    const middle = entry.phases[1];
    const data = await readFile(resolve(output, middle.file));
    await writeFile(resolve(thumbnails, `${entry.id}.png`), data);
    entry.thumbnailCapture = { file: `../thumbnails/${entry.id}.png`, sha256: sha(data), bytes: data.length, phase: middle.time };
  }
}
// Strip source URLs and machine-specific paths from the shareable research record.
const sanitized = JSON.parse(JSON.stringify(evidence, (key, value) => {
  if (/^(url|href|location|sourceURL|downloadPath)$/i.test(key)) return undefined;
  if (typeof value === 'string' && /(?:file:\/\/\/|\/Users\/)/.test(value)) return 'local standalone HTML';
  return value;
}));
sanitized.importedAt = new Date().toISOString();
sanitized.source = 'vfx-lab/index.html';
sanitized.round = round;
sanitized.exportSha256 = sha(await readFile(source));
await writeFile(resolve(output, 'evidence.json'), JSON.stringify(sanitized, null, 2) + '\n');
console.log(JSON.stringify({ round, entries: seen.size, output: `results/${round}/evidence.json` }));
