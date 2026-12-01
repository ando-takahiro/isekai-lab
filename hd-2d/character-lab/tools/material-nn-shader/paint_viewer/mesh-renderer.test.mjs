import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {readFile} from "node:fs/promises";

const rendererPath=new URL("./mesh_renderer.js",import.meta.url);
const rendererSource=await readFile(rendererPath,"utf8");

class Element{
  constructor(tag="div"){this.tagName=tag.toUpperCase();this.dataset={};this.hidden=false;this.textContent="";this.children=[];this.className="";this.classList={values:new Set,toggle:(name,on)=>{if(on)this.classList.values.add(name);else this.classList.values.delete(name)}}}
  append(...values){this.children.push(...values)}
  appendChild(value){this.children.push(value);return value}
  prepend(value){this.children.unshift(value)}
  click(){this.clicked=true;this.onclick?.({currentTarget:this})}
}

function encoded(type,values){return Buffer.from(new type(values).buffer).toString("base64")}

function harness(){
  const calls={shaders:[],uniforms:{},drawElements:[],enabled:[],disabled:[],deleted:[],lost:false},gl={
    VERTEX_SHADER:1,FRAGMENT_SHADER:2,COMPILE_STATUS:3,LINK_STATUS:4,ARRAY_BUFFER:5,ELEMENT_ARRAY_BUFFER:6,STATIC_DRAW:7,FLOAT:8,TRIANGLES:9,UNSIGNED_INT:10,DEPTH_TEST:11,CULL_FACE:12,LEQUAL:13,DEPTH_BUFFER_BIT:14,FRAMEBUFFER:15,RGBA:16,UNSIGNED_BYTE:17,NO_ERROR:0,
    createShader:type=>({type}),shaderSource:(shader,source)=>{shader.source=source;calls.shaders.push(source)},compileShader(){},getShaderParameter:()=>true,getShaderInfoLog:()=>"",createProgram:()=>({}),attachShader(){},linkProgram(){},getProgramParameter:()=>true,getProgramInfoLog:()=>"",createBuffer:()=>({}),bindBuffer(){},bufferData(){},createVertexArray:()=>({}),bindVertexArray(){},enableVertexAttribArray(){},vertexAttribPointer(){},viewport(){},disable:value=>calls.disabled.push(value),enable:value=>calls.enabled.push(value),useProgram(){},drawArrays(){},depthFunc(){},clearDepth(){},clear(){},getUniformLocation:(_,name)=>name,uniform3fv:(name,value)=>{calls.uniforms[name]=[...value]},uniform2f:(name,...value)=>{calls.uniforms[name]=value},uniform1f:(name,value)=>{calls.uniforms[name]=value},uniform1i:(name,value)=>{calls.uniforms[name]=value},drawElements:(...value)=>calls.drawElements.push(value),bindFramebuffer(){},readPixels:(_x,_y,_w,_h,_f,_t,out)=>out.set([1,2,3,255]),getError:()=>0,deleteVertexArray:value=>calls.deleted.push(value),deleteBuffer:value=>calls.deleted.push(value),deleteProgram:value=>calls.deleted.push(value),getExtension:name=>name==="WEBGL_lose_context"?{loseContext:()=>{calls.lost=true}}:null
  };
  const canvas=new Element("canvas");Object.assign(canvas,{clientWidth:800,clientHeight:400,width:0,height:0,getContext:()=>gl,toDataURL:()=>"data:image/png;base64,x",setPointerCapture(){},addEventListener(name,handler){this[`on${name}`]=handler}});
  const h1=new Element("h1"),header=new Element("header"),intro=new Element("p"),status=new Element(),readout=new Element(),diagnostic=new Element("pre"),aside=new Element("aside"),pointPanel=new Element(),coverage=new Element("button"),shape=new Element("button"),toggleMode=new Element("button"),auto=new Element("button"),copy=new Element("button"),capture=new Element("button"),baseline=new Element("button"),inspect=new Element("button");header.append(h1,intro);
  const halfButtons=[...["screen-left","screen-right","all"]].map(value=>{const button=new Element("button");button.dataset.half=value;return button}),cameraButton=new Element("button");cameraButton.dataset.camera="90,0,2";
  const bySelector=new Map([["#view",canvas],["#status",status],["#camera-readout",readout],["#diagnostic",diagnostic],["h1",h1],["header",header],["header .sub",intro],["aside",aside],["#point-count-panel",pointPanel],["#toggle-coverage",coverage],["#shape-mode",shape],["#toggle-mode",toggleMode],["#auto",auto],["#copy-camera",copy],["#capture",capture],["#capture-baseline",baseline],["#inspect",inspect]]);
  const document={querySelector:selector=>bySelector.get(selector),querySelectorAll:selector=>selector==="[data-half]"?halfButtons:selector==="[data-camera]"?[cameraButton]:selector==="[data-point-set]"?[]:[],createElement:tag=>new Element(tag)};
  const frames=[];let nextFrame=1;const input={schema:"isekai.mesh-viewer",version:1,vertices:3,triangles:1,positionsBase64:encoded(Float32Array,[-1,-1,0,1,-1,0,0,1,0]),normalsBase64:encoded(Float32Array,[0,0,1,0,0,1,0,0,1]),colorsBase64:encoded(Float32Array,[1,0,0,0,1,0,0,0,1]),indicesBase64:encoded(Uint32Array,[0,1,2]),fovDegrees:49.1,viewConfig:{initialHalf:"all",initialMode:"raw",initialCapeVisible:false,initialCamera:{yaw:0,pitch:0,radius:1,target:[0,0,0]}},focusViews:[{label:"顔",yaw:20,pitch:10,radius:.7,target:[0,.4,0]}],rawNote:"実メッシュ入力",sourceHashes:{mesh:"abc"}};
  const context={window:{__ALL_VIEW_INPUT__:input},document,navigator:{clipboard:{writeText:async()=>{}}},devicePixelRatio:2,performance:{now:()=>0},requestAnimationFrame:callback=>{frames.push(callback);return nextFrame++},cancelAnimationFrame(){},atob:value=>Buffer.from(value,"base64").toString("binary"),Uint8Array,Float32Array,Uint32Array,Math,Map,Promise,Error,Infinity};context.window.window=context.window;
  vm.runInNewContext(rendererSource,context,{filename:"mesh_renderer.js"});
  return{api:context.window.__allViewPaint,calls,canvas,frames,halfButtons,cameraButton,shape,toggleMode,auto,coverage,pointPanel,header,h1,intro,aside,inspect,baseline,step(time=16){const callback=frames.shift();assert.ok(callback,"a frame is scheduled");callback(time)}};
}

test("camera basis and perspective projection use view z as clip w",async()=>{
  const h=harness(),api=h.api;let ready=false;api.ready.then(()=>{ready=true});await Promise.resolve();assert.equal(ready,false,"ready must wait for a rendered frame");
  const changed=api.setViewState({camera:{yaw:0,pitch:0,radius:1,target:[0,0,0]},half:"screenLeft",mode:"shape",cape:false,pointSet:"added"});let changedDone=false;changed.then(()=>{changedDone=true});await Promise.resolve();assert.equal(changedDone,false,"state promise must wait for the next rendered frame");h.step();await Promise.all([api.ready,changed]);
  assert.deepEqual(h.calls.uniforms.camera,[0,0,1]);assert.deepEqual(h.calls.uniforms.forward,[0,0,-1]);assert.ok(h.calls.uniforms.right.every((value,index)=>Math.abs(value-[1,0,0][index])<1e-12));assert.ok(h.calls.uniforms.up.every((value,index)=>Math.abs(value-[0,1,0][index])<1e-12));
  const nearDepth=api._projectPoint([.2,0,0]),farther=api._projectPoint([.2,0,-1]);assert.equal(nearDepth.clip[3],nearDepth.view[2]);assert.equal(farther.clip[3],farther.view[2]);assert.ok(Math.abs(nearDepth.ndc[0]/farther.ndc[0]-2)<1e-12,"x perspective must halve when z doubles");assert.equal(api._projectPoint([0,0,.995]).visible,false,"before near plane is clipped");assert.equal(api._projectPoint([0,0,-100]).visible,false,"beyond far plane is clipped");
  const snapshot=api.snapshot();assert.equal(snapshot.kind,"mesh");assert.equal(snapshot.cape,false);assert.equal(snapshot.pointSet,"expanded","unsupported added-only mode falls back");assert.equal(snapshot.renderDiagnostics.projection,"perspective-w=z");assert.deepEqual(snapshot.sourceHashes,{mesh:"abc"});assert.equal(h.calls.uniforms.nearPlane,.01);assert.equal(h.calls.uniforms.farPlane,100);
});

test("shader preserves indexed geometry and clips halves only in the fragment stage",()=>{
  const h=harness(),vertex=h.calls.shaders.find(source=>source.includes("layout(location=2)")),fragment=h.calls.shaders.find(source=>source.includes("worldX")&&source.includes("discard"));assert.match(vertex,/gl_Position=vec4\([^;]+,clipZ,z\)/);assert.doesNotMatch(vertex,/position\s*=|vec4\(2\)/);assert.match(fragment,/worldX>0\.0/);assert.match(fragment,/worldX<0\.0/);assert.match(fragment,/discard/);assert.equal(h.calls.drawElements.length,0);h.step();assert.deepEqual(h.calls.drawElements[0],[h.calls.drawElements[0][0],3,h.calls.drawElements[0][2],0]);assert.ok(h.calls.enabled.includes(h.calls.enabled.find(value=>value===11)),"depth testing is enabled");assert.ok(h.calls.disabled.includes(12),"face culling is explicitly disabled");
});

test("visible controls, focus views, pointer input and state promises are wired",async()=>{
  const h=harness(),api=h.api;assert.equal(api.snapshot().cape,false,"initial cape intent is retained without a mesh mask");assert.equal(h.h1.textContent,"実三角形メッシュ形状診断");assert.match(h.intro.textContent,/実際の三角形/);assert.equal(h.header.children.at(-1).textContent,"実メッシュ入力");assert.equal(h.coverage.hidden,true);assert.equal(h.pointPanel.hidden,true);assert.equal(h.toggleMode.textContent,"頂点色を見る");assert.equal(h.aside.children[0].children[1].children[0].textContent,"顔");
  h.cameraButton.click();h.halfButtons[1].click();h.shape.click();h.canvas.onpointerdown({preventDefault(){},pointerId:1,clientX:10,clientY:10});h.canvas.onpointermove({preventDefault(){},pointerId:1,clientX:20,clientY:15,buttons:1});h.canvas.onpointerup({pointerId:1});h.canvas.onwheel({preventDefault(){},deltaY:20});const pending=api.setCape(false);let done=false;pending.then(()=>{done=true});await Promise.resolve();assert.equal(done,false);h.step();await pending;const state=api.snapshot();assert.equal(state.half,"screenRight");assert.equal(state.mode,"shape");assert.equal(state.cape,false);assert.notEqual(state.camera.yaw,90,"drag updates the preset camera");assert.ok(state.camera.radius>2,"wheel zoom is wired");
  const focus=h.aside.children[0].children[1].children[0];focus.click();h.step();assert.equal(api.snapshot().camera.yaw,20);h.toggleMode.click();h.step();assert.equal(api.snapshot().mode,"raw","vertex colour control selects raw vertex RGB");h.baseline.click();assert.deepEqual([h.canvas.width,h.canvas.height],[256,256]);h.inspect.click();assert.match(h.api.readback().renderDiagnostics.halfClip,/fragment/);
  const waiting=api.setCamera(10,0,1);api.dispose();assert.equal(await waiting,false);assert.equal(h.calls.lost,true);assert.ok(h.calls.deleted.length>0);
});
