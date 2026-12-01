import { Color3, DynamicTexture, Scene, Texture } from "@babylonjs/core";

export type TerrainTextureName = "rock" | "stone" | "dirt" | "moss" | "wood" | "water";
export interface TerrainTextures { atlas: DynamicTexture; tiles: Record<TerrainTextureName, DynamicTexture>; regions: Record<TerrainTextureName, { u: number; v: number }>; colors: Record<TerrainTextureName, Color3>; }

// This viewer runs on a browser Canvas2D; Babylon types expose only a subset.
type PaintContext = CanvasRenderingContext2D;
type Paint = [base: string, light: string, dark: string, accent: string];
const SIZE = 64;

/** Original, seeded, seamless pixel-scale material tiles. No image or network dependency. */
export function createTerrainTextures(scene: Scene, seed: number): TerrainTextures {
  const atlas = new DynamicTexture("terrain-procedural-atlas", { width: 192, height: 128 }, scene, false, Texture.NEAREST_SAMPLINGMODE);
  atlas.wrapU = Texture.WRAP_ADDRESSMODE; atlas.wrapV = Texture.WRAP_ADDRESSMODE;
  const atlasContext = atlas.getContext();
  const names: TerrainTextureName[] = ["rock", "stone", "dirt", "moss", "wood", "water"];
  const palette: Record<TerrainTextureName, Paint> = {
    rock: ["#4b4842", "#74695a", "#302f2d", "#9a8267"], stone: ["#62645f", "#8a887d", "#3e423f", "#aaa493"],
    dirt: ["#684934", "#7b5940", "#4b3429", "#9b7049"], moss: ["#3f5940", "#668055", "#293c2e", "#85995d"],
    wood: ["#70452e", "#9b6842", "#422a20", "#bd8753"], water: ["#285a70", "#4e8aa0", "#183f55", "#81b6bd"],
  };
  const tiles = {} as Record<TerrainTextureName, DynamicTexture>;
  names.forEach((name, index) => {
    const tile = new DynamicTexture(`terrain-${name}`, { width: SIZE, height: SIZE }, scene, false, Texture.NEAREST_SAMPLINGMODE);
    const context = tile.getContext();
    paintMaterial(context as unknown as PaintContext, name, palette[name], seeded(seed ^ Math.imul(index + 1, 0x9e3779b9)));
    tile.wrapU = Texture.WRAP_ADDRESSMODE; tile.wrapV = Texture.WRAP_ADDRESSMODE; tile.update(false); tiles[name] = tile;
    atlasContext.drawImage(context.canvas, (index % 3) * SIZE, Math.floor(index / 3) * SIZE);
  });
  atlas.update(false);
  return { atlas, tiles, regions: Object.fromEntries(names.map((name, index) => [name, { u: (index % 3) / 3, v: Math.floor(index / 3) / 2 }])) as TerrainTextures["regions"], colors: Object.fromEntries(names.map((name) => [name, Color3.FromHexString(palette[name][0])])) as TerrainTextures["colors"] };
}

function seeded(seed: number): () => number { let state = (seed >>> 0) || 1; return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296; }
function paintMaterial(ctx: PaintContext, name: TerrainTextureName, colors: Paint, random: () => number): void {
  ctx.imageSmoothingEnabled = false; ctx.fillStyle = colors[0]; ctx.fillRect(0, 0, SIZE, SIZE);
  if (name === "rock") paintRock(ctx, colors, random); else if (name === "stone") paintStone(ctx, colors, random); else if (name === "dirt") paintDirt(ctx, colors, random); else if (name === "moss") paintMoss(ctx, colors, random); else if (name === "wood") paintWood(ctx, colors, random); else paintWater(ctx, colors, random);
}
function wrapped(ctx: PaintContext, x: number, y: number, draw: (ox: number, oy: number) => void): void { for (const ox of [-SIZE, 0, SIZE]) for (const oy of [-SIZE, 0, SIZE]) draw(x + ox, y + oy); }
function polygon(ctx: PaintContext, points: Array<[number, number]>): void { ctx.beginPath(); ctx.moveTo(points[0][0], points[0][1]); for (let point = 1; point < points.length; point++) ctx.lineTo(points[point][0], points[point][1]); ctx.closePath(); ctx.fill(); }

function paintRock(ctx: PaintContext, colors: Paint, random: () => number): void {
  // Offset facets form geological planes instead of scattered confetti marks.
  for (let row = 0; row < 4; row++) for (let column = 0; column < 4; column++) {
    const x = column * 17 + (row % 2) * 7 + 4, y = row * 17 + 4, radius = 10 + Math.floor(random() * 4), shade = random() < .48 ? colors[1] : colors[2];
    ctx.fillStyle = shade;
    wrapped(ctx, x, y, (cx, cy) => polygon(ctx, [[cx - radius, cy - 5], [cx - 3, cy - radius], [cx + radius - 2, cy - 6], [cx + radius, cy + 6], [cx + 3, cy + radius], [cx - radius + 2, cy + 7]]));
    if (random() < .52) { ctx.strokeStyle = colors[3]; ctx.lineWidth = 1; wrapped(ctx, x, y, (cx, cy) => { ctx.beginPath(); ctx.moveTo(cx - radius + 3, cy - 2); ctx.lineTo(cx - 1, cy + 1); ctx.lineTo(cx + 4, cy + radius - 3); ctx.stroke(); }); }
  }
}
function paintStone(ctx: PaintContext, colors: Paint, random: () => number): void {
  ctx.fillStyle = colors[2]; ctx.fillRect(0, 0, SIZE, SIZE); const rows = [0, 15, 31, 47, 64];
  for (let row = 0; row < rows.length - 1; row++) { let x = (row % 2) * -10; while (x < SIZE + 12) {
    const width = 17 + Math.floor(random() * 11), top = rows[row] + 2, bottom = rows[row + 1] - 2; ctx.fillStyle = random() < .7 ? colors[0] : colors[1];
    wrapped(ctx, x + width / 2, (top + bottom) / 2, (cx, cy) => polygon(ctx, [[cx - width / 2 + 1, cy - 6], [cx + width / 2 - 2, cy - 6], [cx + width / 2, cy - 3], [cx + width / 2 - 2, cy + 6], [cx - width / 2 + 2, cy + 6], [cx - width / 2, cy + 2]]));
    if (random() < .22) { ctx.fillStyle = colors[3]; wrapped(ctx, x + 5, top + 5, (cx, cy) => ctx.fillRect(cx, cy, 2, 1)); } x += width + 2;
  } }
}
function paintDirt(ctx: PaintContext, colors: Paint, random: () => number): void {
  for (let n = 0; n < 10; n++) { const x = Math.floor(random() * SIZE), y = Math.floor(random() * SIZE), rx = 8 + Math.floor(random() * 12), ry = 4 + Math.floor(random() * 7); ctx.fillStyle = random() < .55 ? colors[1] : colors[2]; ctx.globalAlpha = .28; wrapped(ctx, x, y, (cx, cy) => { ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); }); }
  ctx.globalAlpha = 1; for (let n = 0; n < 8; n++) { ctx.fillStyle = n % 3 ? colors[2] : colors[3]; ctx.fillRect(Math.floor(random() * SIZE), Math.floor(random() * SIZE), 1 + Math.floor(random() * 2), 1); }
}
function paintMoss(ctx: PaintContext, colors: Paint, random: () => number): void {
  for (let cluster = 0; cluster < 9; cluster++) { const x = Math.floor(random() * SIZE), y = Math.floor(random() * SIZE), radius = 4 + Math.floor(random() * 6); ctx.fillStyle = cluster % 3 ? colors[1] : colors[2]; for (let leaf = 0; leaf < 4; leaf++) wrapped(ctx, x + Math.floor(random() * radius) - radius / 2, y + Math.floor(random() * radius) - radius / 2, (cx, cy) => { ctx.beginPath(); ctx.arc(cx, cy, 2 + Math.floor(random() * 2), 0, Math.PI * 2); ctx.fill(); }); if (cluster % 2 === 0) { ctx.fillStyle = colors[3]; wrapped(ctx, x + 1, y - 1, (cx, cy) => ctx.fillRect(cx, cy, 2, 1)); } }
}
function paintWood(ctx: PaintContext, colors: Paint, random: () => number): void {
  ctx.fillStyle = colors[2]; ctx.fillRect(0, 0, SIZE, SIZE); for (let board = 0; board < 5; board++) { const y = board * 13 + 2; ctx.fillStyle = board % 2 ? colors[0] : colors[1]; ctx.fillRect(0, y, SIZE, 10); ctx.fillStyle = colors[2]; ctx.fillRect(0, y + 10, SIZE, 2); for (let grain = 0; grain < 5; grain++) { const x = Math.floor(random() * SIZE), length = 6 + Math.floor(random() * 13), gy = y + 3 + Math.floor(random() * 4); ctx.fillStyle = random() < .7 ? colors[2] : colors[3]; wrapped(ctx, x, gy, (cx, cy) => ctx.fillRect(cx, cy, length, 1)); } if (random() < .55) { const knot = 10 + Math.floor(random() * 45); ctx.fillStyle = colors[2]; wrapped(ctx, knot, y + 6, (cx, cy) => { ctx.fillRect(cx - 2, cy, 5, 1); ctx.fillRect(cx - 1, cy - 1, 3, 3); }); } }
}
function paintWater(ctx: PaintContext, colors: Paint, random: () => number): void {
  for (let n = 0; n < 24; n++) { const x = Math.floor(random() * SIZE), y = Math.floor(random() * SIZE), length = 7 + Math.floor(random() * 17); ctx.fillStyle = n % 4 === 0 ? colors[3] : n % 2 ? colors[1] : colors[2]; ctx.globalAlpha = n % 4 === 0 ? .65 : .48; wrapped(ctx, x, y, (cx, cy) => ctx.fillRect(cx, cy, length, 1)); } ctx.globalAlpha = 1;
}
