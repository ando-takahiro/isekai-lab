/** Pure physical-scale selection of sparse authored cliff-section events. */
export type BoundaryPoint = { x: number; y: number; z: number };
export type BoundarySegment = { a: BoundaryPoint; b: BoundaryPoint };
export type SelectiveSectionOptions = { span: number; coverage: number; maxEvents?: number; minRunLength?: number };
export type SectionEvent = { loop: number; start: number; end: number };
export type SelectiveBoundaryPlan = { contours: BoundarySegment[]; weights: Map<string, number>; events: SectionEvent[] };

const keyOf = (point: BoundaryPoint) => `${point.x.toFixed(6)}:${point.z.toFixed(6)}`;
const lengthOf = (segment: BoundarySegment) => Math.hypot(segment.b.x - segment.a.x, segment.b.z - segment.a.z);

/** Keeps oriented contours separate, including holes, rather than treating them as one perimeter. */
function loopsOf(segments: BoundarySegment[]): BoundarySegment[][] {
  const remaining = segments.map(segment => ({ ...segment })), loops: BoundarySegment[][] = [];
  while (remaining.length) {
    const first = remaining.pop()!, loop = [first], start = keyOf(first.a); let end = keyOf(first.b);
    while (end !== start) {
      const index = remaining.findIndex(segment => keyOf(segment.a) === end);
      if (index < 0) break;
      const next = remaining.splice(index, 1)[0]; loop.push(next); end = keyOf(next.b);
    }
    loops.push(loop);
  }
  return loops;
}

/** Small inspection surface for evidence scripts; compilation does not consume it. */
export function inspectBoundaryLoops(segments: BoundarySegment[]): Array<{ segments: number; length: number; closed: boolean }> {
  return loopsOf(segments).map(loop => ({ segments: loop.length, length: loop.reduce((sum, segment) => sum + lengthOf(segment), 0), closed: Boolean(loop.length) && keyOf(loop[0].a) === keyOf(loop[loop.length - 1].b) }));
}

/**
 * Splits only at selected event endpoints and assigns a raised-cosine envelope.
 * Turn detection samples at a physical window, so dense cubic/bevel points cannot
 * manufacture a sequence of tiny semantic runs.
 */
export function planSelectiveBoundarySections(segments: BoundarySegment[], tileSize: number, option: SelectiveSectionOptions): SelectiveBoundaryPlan {
  const loops = loopsOf(segments), candidates: Array<{ loop: number; start: number; end: number; rank: number }> = [];
  const physicalWindow = Math.max(tileSize * 2, option.span * .25), minRun = option.minRunLength ?? option.span;
  for (let loopIndex = 0; loopIndex < loops.length; loopIndex++) {
    let loop = loops[loopIndex]; if (!loop.length) continue;
    const lengths = loop.map(lengthOf), total = lengths.reduce((sum, value) => sum + value, 0); if (total <= 1e-8) continue;
    const physicalDirection = (from: number, step: 1 | -1) => {
      let x = 0, z = 0, y = 0, walked = 0, index = from;
      while (walked < physicalWindow && walked < total) {
        const segment = loop[(index + loop.length) % loop.length], a = segment.a, b = segment.b;
        x += b.x - a.x; z += b.z - a.z; y += b.y - a.y; walked += lengthOf(segment); index += step;
      }
      const length = Math.hypot(x, z) || 1; return { x: x / length, z: z / length, slope: y / Math.max(walked, 1e-8) };
    };
    const prefixBeforeRotation = [0]; for (const length of lengths) prefixBeforeRotation.push(prefixBeforeRotation[prefixBeforeRotation.length - 1] + length);
    const breakCandidates: Array<{ index: number; at: number; strength: number }> = [];
    for (let index = 0; index < loop.length; index++) {
      const before = physicalDirection(index - 1, -1), after = physicalDirection(index, 1);
      const turn = .57 - (before.x * after.x + before.z * after.z), height = Math.abs(before.slope - after.slope) - .35;
      if (turn > 0 || height > 0) breakCandidates.push({ index, at: prefixBeforeRotation[index], strength: Math.max(turn, height) }); // about 55° or a meaningful height junction at physical scale
    }
    // A smooth cubic corner can trigger several adjacent samples. Collapse all
    // candidates within one physical window to its strongest representative so
    // they cannot manufacture a chain of unusably short runs.
    const mergeWindow = Math.max(physicalWindow, minRun * .6), groups: Array<Array<{ index: number; at: number; strength: number }>> = [];
    for (const candidate of breakCandidates) {
      const group = groups[groups.length - 1];
      if (group && candidate.at - group[0].at <= mergeWindow) group.push(candidate); else groups.push([candidate]);
    }
    if (groups.length > 1 && groups[0][0].at + total - groups[groups.length - 1][groups[groups.length - 1].length - 1].at <= mergeWindow) groups[0].unshift(...groups.pop()!);
    const breaks = groups.map(group => group.reduce((best, candidate) => candidate.strength > best.strength || (candidate.strength === best.strength && candidate.index < best.index) ? candidate : best).index).sort((a, b) => a - b);
    if (breaks.length) { const first = breaks[0]; loop = loop.slice(first).concat(loop.slice(0, first)); loops[loopIndex] = loop; }
    const prefix = [0]; for (const segment of loop) prefix.push(prefix[prefix.length - 1] + lengthOf(segment));
    const runStarts = breaks.length ? breaks.map(index => (index - breaks[0] + loop.length) % loop.length).sort((a, b) => a - b) : [0];
    if (runStarts[0] !== 0) runStarts.unshift(0);
    for (let index = 0; index < runStarts.length; index++) {
      const startIndex = runStarts[index], endIndex = index + 1 < runStarts.length ? runStarts[index + 1] : loop.length, runLength = prefix[endIndex] - prefix[startIndex];
      if (runLength < minRun) continue;
      const eventLength = Math.min(option.span, runLength * .8); if (eventLength <= 1e-8) continue;
      const center = (prefix[startIndex] + prefix[endIndex]) / 2;
      let height = 0; for (let segment = startIndex; segment < endIndex; segment++) height += (loop[segment].a.y + loop[segment].b.y) * lengthOf(loop[segment]) / 2;
      candidates.push({ loop: loopIndex, start: center - eventLength / 2, end: center + eventLength / 2, rank: runLength * 1_000 + height / Math.max(runLength, 1) });
    }
  }
  const totalLength = loops.flat().reduce((sum, segment) => sum + lengthOf(segment), 0), events: SectionEvent[] = [];
  let available = totalLength * option.coverage;
  candidates.sort((a, b) => b.rank - a.rank || a.loop - b.loop || a.start - b.start);
  for (const candidate of candidates) {
    if (events.length >= (option.maxEvents ?? 1) || available <= 1e-8) break;
    const length = Math.min(candidate.end - candidate.start, available); if (length <= 1e-8) break;
    const center = (candidate.start + candidate.end) / 2;
    events.push({ loop: candidate.loop, start: center - length / 2, end: center + length / 2 }); available -= length;
  }
  const contours: BoundarySegment[] = [], weights = new Map<string, number>();
  for (let loopIndex = 0; loopIndex < loops.length; loopIndex++) {
    const loop = loops[loopIndex], local = events.filter(event => event.loop === loopIndex), prefix = [0]; for (const segment of loop) prefix.push(prefix[prefix.length - 1] + lengthOf(segment));
    const weightAt = (at: number) => local.reduce((weight, event) => {
      if (at < event.start - 1e-8 || at > event.end + 1e-8) return weight;
      const u = Math.max(0, Math.min(1, (at - event.start) / (event.end - event.start))); return Math.max(weight, Math.sin(Math.PI * u) ** 2);
    }, 0);
    for (let index = 0; index < loop.length; index++) {
      // Contour clipping can leave sub-micron residual edges at a shared knot.
      // They cannot form a useful wall face and collide with the mesh weld key.
      const segment = loop[index], length = lengthOf(segment); if (length <= 1e-5) continue;
      const cuts = [...new Set(local.flatMap(event => [event.start, (event.start + event.end) / 2, event.end]).filter(at => at > prefix[index] + 1e-5 && at < prefix[index + 1] - 1e-5).sort((a, b) => a - b))];
      const rawPoints = [segment.a, ...cuts.map(at => { const u = (at - prefix[index]) / length; return { x: segment.a.x + (segment.b.x - segment.a.x) * u, y: segment.a.y + (segment.b.y - segment.a.y) * u, z: segment.a.z + (segment.b.z - segment.a.z) * u }; }), segment.b];
      const rawTimes = [prefix[index], ...cuts, prefix[index + 1]], points: BoundaryPoint[] = [], times: number[] = [];
      for (let point = 0; point < rawPoints.length; point++) if (!points.length || Math.hypot(rawPoints[point].x - points[points.length - 1].x, rawPoints[point].z - points[points.length - 1].z) > 1e-8) { points.push(rawPoints[point]); times.push(rawTimes[point]); }
      for (let point = 0; point + 1 < points.length; point++) contours.push({ a: points[point], b: points[point + 1] });
      for (let point = 0; point < points.length; point++) weights.set(keyOf(points[point]), weightAt(times[point]));
    }
  }
  return { contours, weights, events };
}
