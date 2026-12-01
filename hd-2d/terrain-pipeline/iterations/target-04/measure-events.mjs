import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {buildContourSurface} from '../../src/contour.ts';
import {planSelectiveBoundarySections,inspectBoundaryLoops} from '../../src/boundary-runs.ts';
const input=resolve(process.argv[2]??resolve(import.meta.dirname,'cave-balanced.agent.json')),output=resolve(process.argv[3]??resolve(import.meta.dirname,'event-plan-balanced.json'));
const spec=JSON.parse(await readFile(input));const layers=[];
for(const layer of spec.layers){if(!layer.profile?.selectiveSection)continue;const boundary=buildContourSurface(layer,spec.width,spec.depth,spec.tileSize).boundary,p=planSelectiveBoundarySections(boundary,spec.tileSize,layer.profile.selectiveSection),length=boundary.reduce((s,e)=>s+Math.hypot(e.b.x-e.a.x,e.b.z-e.a.z),0),support=p.events.reduce((s,e)=>s+e.end-e.start,0);layers.push({id:layer.id,events:p.events.length,maxEvents:layer.profile.selectiveSection.maxEvents??1,supportLength:support,contourLength:length,supportRatio:support/length,coverage:layer.profile.selectiveSection.coverage,loops:inspectBoundaryLoops(boundary)});}
await writeFile(output,JSON.stringify({measuredFrom:'buildContourSurface boundary -> planSelectiveBoundarySections; diagnostic, not compiled mesh event metadata',layers},null,2)+'\n');
console.log(JSON.stringify({layers:layers.length,events:layers.reduce((s,l)=>s+l.events,0)}));
