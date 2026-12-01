import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { compileMap } from "../../src/compile.ts";

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: mesh-receipt.mjs INPUT OUTPUT");
const raw = await readFile(input);
const start = performance.now();
const compiled = compileMap(JSON.parse(raw));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const result = {
  inputSha256: sha(raw),
  compiledSha256: sha(JSON.stringify(compiled)),
  stats: compiled.stats,
  bounds: compiled.bounds,
  compileSeconds: (performance.now() - start) / 1000,
};
await writeFile(output, JSON.stringify(result, null, 2) + "\n");
console.log(`Node compiled ${compiled.stats.triangles} triangles`);
