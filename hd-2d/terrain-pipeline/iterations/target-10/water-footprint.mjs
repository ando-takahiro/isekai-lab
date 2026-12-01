import {sampleCaveAir} from '../../src/cave-volume.ts';

/** Connected horizontal air component, extended one cell beneath opaque banks. */
export function riverFootprint(spec, cave, level, seed, padding=1){
 const {width,depth,tileSize}=spec,air=Array.from({length:width*depth},(_,i)=>sampleCaveAir(cave,(i%width+.5)*tileSize,level,(Math.floor(i/width)+.5)*tileSize,spec.seed)<0);
 const sx=Math.floor(seed[0]/tileSize),sz=Math.floor(seed[1]/tileSize),start=sz*width+sx;
 if(sx<0||sz<0||sx>=width||sz>=depth||!air[start])throw Error('River seed must be inside air at water level');
 const mask=Array(width*depth).fill(0),queue=[start];mask[start]=1;
 for(let k=0;k<queue.length;k++){const i=queue[k],x=i%width,z=Math.floor(i/width);for(const j of[x?i-1:-1,x+1<width?i+1:-1,z?i-width:-1,z+1<depth?i+width:-1])if(j>=0&&air[j]&&!mask[j]){mask[j]=1;queue.push(j);}}
 const tiles=mask.slice();for(const i of queue){const x=i%width,z=Math.floor(i/width);for(let dz=-padding;dz<=padding;dz++)for(let dx=-padding;dx<=padding;dx++)if(x+dx>=0&&x+dx<width&&z+dz>=0&&z+dz<depth)tiles[(z+dz)*width+x+dx]=1;}
 return{tiles,raw:mask,report:{seed,level,componentCells:queue.length,paddedCells:tiles.filter(Boolean).length,padding,rule:'Connected air slice at water height; padding extends under the opaque banks.'}};
}
