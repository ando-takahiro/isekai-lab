#!/usr/bin/env python3
"""Export a material-runtime package and build the shared offline paint viewer."""
from __future__ import annotations
import argparse, base64, hashlib, json, math, re
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
LAB = HERE.parents[2]
RENDERER = HERE / "renderer.js"
LOADER = HERE / "loader.js"
OUTER_TEMPLATE = HERE / "outer.template.html"
MESH_RENDERER = HERE / "mesh_renderer.js"
SCHEMA = "isekai.paint-viewer"
VERSION = 1
SH_C0 = 0.28209479177387814
TINY_PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==")
RAW_ONLY_UI = r'''(()=>{const input=window.__ALL_VIEW_INPUT__;if(!input.rawOnly)return;const colour=document.querySelector("#toggle-mode"),coverage=document.querySelector("#toggle-coverage"),heading=document.querySelector("header"),api=window.__allViewPaint;coverage.hidden=true;const note=document.createElement("p");note.className="sub";note.textContent=input.rawNote||"LGM保存直後・色移し／投影塗りなし。元のGS色と、同じαの中立チェッカー形状表示だけです。";heading.appendChild(note);const setMode=api.setMode.bind(api),setViewState=api.setViewState.bind(api);api.setMode=(mode)=>setMode(mode==="shape"?"shape":"raw");api.setViewState=(state={})=>setViewState({...state,mode:state.mode==="shape"?"shape":"raw",coverage:false});const sync=()=>{if(colour.textContent!=="元の色")colour.textContent="元の色";};colour.onclick=()=>{api.setMode("raw");sync();};new MutationObserver(sync).observe(colour,{childList:true,characterData:true,subtree:true});sync();})();'''

def digest(p: Path) -> str: return hashlib.sha256(p.read_bytes()).hexdigest()
def image_url(p: Path) -> str: return "data:image/png;base64," + base64.b64encode(p.read_bytes()).decode("ascii")

def parse_ply(path: Path):
    blob = path.read_bytes(); marker = b"end_header\n"
    try: end = blob.index(marker) + len(marker)
    except ValueError: raise ValueError("PLY end_header is missing")
    header = blob[:end].decode("ascii")
    if "format binary_little_endian 1.0" not in header: raise ValueError("binary little-endian PLY required")
    found = re.search(r"element vertex (\d+)", header)
    if not found: raise ValueError("PLY vertex element is missing")
    fields = re.findall(r"property float (\w+)", header)
    want = ["x","y","z","f_dc_0","f_dc_1","f_dc_2","opacity","scale_0","scale_1","scale_2","rot_0","rot_1","rot_2","rot_3"]
    if fields != want: raise ValueError("unexpected PLY fields")
    rows = np.frombuffer(blob, dtype="<f4", offset=end)
    if rows.size != int(found.group(1)) * len(fields): raise ValueError("PLY byte length does not match header")
    return rows.reshape(int(found.group(1)), len(fields)).copy()

def parse_camera(value: str) -> dict:
    try:
        parts = [float(item) for item in value.split(",")]
    except ValueError as error:
        raise argparse.ArgumentTypeError("camera must be yaw,pitch,radius") from error
    if len(parts) != 3 or not all(math.isfinite(item) for item in parts) or parts[2] <= 0:
        raise argparse.ArgumentTypeError("camera must be finite yaw,pitch,radius with radius > 0")
    return {"yaw": parts[0], "pitch": parts[1], "radius": parts[2], "target": [0, 0, 0]}

def validate_focus_views(value) -> list[dict]:
    if not isinstance(value, list) or len(value) > 12: raise ValueError("focus views must be an array of at most 12 views")
    out=[]
    for item in value:
        if not isinstance(item, dict) or not isinstance(item.get("label"), str) or not item["label"].strip() or len(item["label"]) > 80:
            raise ValueError("focus view label is invalid")
        values=[item.get(k) for k in ("yaw","pitch","radius")]
        if not all(isinstance(v,(int,float)) and math.isfinite(v) for v in values) or values[2] <= 0:
            raise ValueError("focus view camera is invalid")
        if not isinstance(item.get("target"),list) or len(item["target"]) != 3 or not all(isinstance(v,(int,float)) and math.isfinite(v) for v in item["target"]):
            raise ValueError("focus view target is invalid")
        out.append({"label":item["label"],"yaw":float(values[0]),"pitch":float(values[1]),"radius":float(values[2]),"target":[float(v) for v in item["target"]]})
    return out

def mask_base64(path: Path, source_count: int, total_count: int) -> str:
    mask=np.load(path, allow_pickle=False)
    if mask.dtype != np.bool_ or mask.ndim != 1 or len(mask) not in (source_count,total_count):
        raise ValueError("cape mask must be a one-dimensional bool .npy with source or candidate point count")
    if len(mask) == source_count: mask=np.concatenate((mask,np.zeros(total_count-source_count,dtype=bool)))
    return base64.b64encode(mask.astype(np.uint8).tobytes()).decode("ascii")

def export_package(package: Path, output: Path, name: str | None = None, view_config: dict | None = None):
    geometry=package/"source-geometry.ply"; attributes=package/"point-attributes.npz"; material_path=package/"material.json"; manifest_path=package/"all-view-paint.json"
    required=[geometry,attributes,material_path,manifest_path]
    images={"hairAtlas":package/"hair-atlas.png","capeAtlas":package/"cape-atlas.png","hairCoverage":package/"hair-coverage.png","capeCoverage":package/"cape-coverage.png"}
    if missing := [str(p) for p in required + list(images.values()) if not p.is_file()]: raise ValueError("missing package files: " + ", ".join(missing))
    ply=parse_ply(geometry); side=np.load(attributes); material=json.loads(material_path.read_text()); manifest=json.loads(manifest_path.read_text())
    if not np.isfinite(ply).all(): raise ValueError("PLY contains non-finite values")
    if np.any(np.linalg.norm(ply[:,10:14],axis=1) < 1e-5): raise ValueError("PLY contains zero quaternion")
    if np.any(np.abs(ply[:,7:10]) > 30): raise ValueError("PLY log scales are outside supported range")
    if not {"point_id","xyz","material","base_rgb"}.issubset(side.files): raise ValueError("point attributes fields are incomplete")
    if not np.array_equal(side["point_id"],np.arange(len(ply))): raise ValueError("point_id binding does not match PLY")
    if side["xyz"].shape != (len(ply),3) or not np.allclose(side["xyz"],ply[:,:3],atol=1e-7): raise ValueError("xyz binding does not match PLY")
    if side["material"].shape != (len(ply),) or not np.isfinite(side["material"]).all() or not np.isin(side["material"],[0,1,2]).all(): raise ValueError("invalid material binding")
    if side["base_rgb"].shape != (len(ply),3) or not np.isfinite(side["base_rgb"]).all(): raise ValueError("invalid base_rgb binding")
    raw=np.clip(.5+SH_C0*ply[:,3:6],0,1); packed=np.empty((len(ply),18),np.float32)
    packed[:,:3]=ply[:,:3]; packed[:,3]=ply[:,6]; packed[:,4:7]=raw; packed[:,7:10]=ply[:,7:10]; packed[:,10:14]=ply[:,10:14]; packed[:,14]=side["material"]; packed[:,15:18]=side["base_rgb"]
    if not np.isfinite(packed).all(): raise ValueError("non-finite point payload")
    hashes={"geometry":digest(geometry),"pointAttributes":digest(attributes),"manifest":digest(manifest_path), **{k:digest(v) for k,v in images.items()}}
    payload={"schema":SCHEMA,"version":VERSION,"name":name or package.parent.name,"vertices":len(ply),"pointStride":18,"pointsBase64":base64.b64encode(packed.astype("<f4").tobytes()).decode("ascii"),"fovDegrees":49.1,"charts":material["charts"],"images":{k:image_url(v) for k,v in images.items()},"hashes":hashes,"lockProof":json.dumps(manifest.get("accepted_locks",{}),ensure_ascii=False,separators=(",",":"))}
    if view_config: payload["viewConfig"] = view_config
    comparison = manifest.get("point_count_comparison")
    if comparison is not None:
        count = comparison.get("baseline_count")
        if type(count) is not int or not 0 < count < len(ply):
            raise ValueError("invalid point-count comparison baseline")
        payload["pointCountComparison"] = {"baselineCount": count,
            "baselineLabel": comparison.get("baseline_label", "標準"),
            "expandedLabel": comparison.get("expanded_label", "点数を増やす")}
    output.parent.mkdir(parents=True,exist_ok=True); output.write_text(json.dumps(payload,ensure_ascii=False,separators=(",",":")))
    return payload

def export_raw_ply(source: Path, output: Path, name: str, view_config: dict | None = None):
    """Pack an untouched stage-1 PLY for inspection, without material paint.

    The portable row order remains the PLY row order.  The schema's colour
    slots deliberately hold the standard clipped C0 RGB conversion; material
    and base RGB are respectively zero and that same raw RGB, so paint and raw
    are mathematically identical even before the raw-only renderer guard.
    """
    ply = parse_ply(source)
    if not np.isfinite(ply).all(): raise ValueError("PLY contains non-finite values")
    if np.any(np.linalg.norm(ply[:,10:14], axis=1) < 1e-5): raise ValueError("PLY contains zero quaternion")
    if np.any(np.abs(ply[:,7:10]) > 30): raise ValueError("PLY log scales are outside supported range")
    raw = np.clip(.5 + SH_C0 * ply[:,3:6], 0, 1).astype(np.float32)
    packed = np.empty((len(ply), 18), np.float32)
    packed[:,:3] = ply[:,:3]
    packed[:,3] = ply[:,6]
    packed[:,4:7] = raw
    packed[:,7:10] = ply[:,7:10]
    packed[:,10:14] = ply[:,10:14]
    packed[:,14] = 0
    packed[:,15:18] = raw
    packed_bytes = packed.astype("<f4").tobytes()
    source_hash = digest(source)
    png_hash = hashlib.sha256(TINY_PNG).hexdigest()
    images = {key: "data:image/png;base64," + base64.b64encode(TINY_PNG).decode("ascii")
              for key in ("hairAtlas", "capeAtlas", "hairCoverage", "capeCoverage")}
    payload = {"schema":SCHEMA, "version":VERSION, "name":name, "vertices":len(ply), "pointStride":18,
               "pointsBase64":base64.b64encode(packed_bytes).decode("ascii"), "fovDegrees":49.1,
               "charts":{"hair":{"y_min":-1,"y_max":1,"center_xz":[0,0],"radii_xz":[1,1]},
                         "cape":{"y_min":-1,"y_max":1}}, "images":images,
               "hashes":{"geometry":source_hash,"pointAttributes":hashlib.sha256(packed_bytes).hexdigest(),
                         "manifest":source_hash, **{key:png_hash for key in images}},
               "rawOnly":True, "rawSourcePlySha256":source_hash,
               "rawSourceFields":["x","y","z","f_dc_0","f_dc_1","f_dc_2","opacity","scale_0","scale_1","scale_2","rot_0","rot_1","rot_2","rot_3"],
               "rawPacking":"18f: xyz,opacity,clipped(.5+C0*f_dc),logscale,quat,material=0,baseRGB=raw"}
    if view_config: payload["viewConfig"] = view_config
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, ensure_ascii=False, separators=(",",":")))
    return payload

def export_raw_comparison(source: Path, candidate: Path, output: Path, name: str, cape_mask: Path | None, focus_views: list[dict], view_config: dict):
    base = parse_ply(source); full = parse_ply(candidate)
    if len(full) <= len(base): raise ValueError("candidate must append points after the baseline prefix")
    # Compare storage bytes, rather than floats: this preserves signed zero and
    # establishes that every baseline PLY row is exactly retained.
    if full[:len(base)].astype("<f4").tobytes() != base.astype("<f4").tobytes():
        raise ValueError("candidate prefix differs from source PLY rows")
    payload=export_raw_ply(candidate, output, name, view_config)
    payload["pointCountComparison"]={"baselineCount":len(base),"baselineLabel":"補修前","expandedLabel":"補修後"}
    payload["rawNote"]="人体のつながりを仮定したGS補修の比較。元GSを残して点を追加しています。"
    if cape_mask is not None: payload["capeMaskBase64"]=mask_base64(cape_mask,len(base),len(full))
    if focus_views: payload["focusViews"]=focus_views
    output.write_text(json.dumps(payload,ensure_ascii=False,separators=(",",":")))
    return payload, hashlib.sha256(base.astype("<f4").tobytes()).hexdigest()

def export_mesh_npz(source: Path, output: Path, name: str, view_config: dict | None = None, focus_views: list[dict] | None = None):
    with np.load(source, allow_pickle=False) as raw:
        if not {"vertices","faces","normals","colors"}.issubset(raw.files): raise ValueError("mesh NPZ requires vertices, faces, normals, colors")
        v,n,c,f=(raw[k] for k in ("vertices","normals","colors","faces"))
    if v.ndim != 2 or v.shape[1] != 3 or n.shape != v.shape or c.shape != v.shape or f.ndim != 2 or f.shape[1] != 3 or len(v) < 3 or len(f) < 1: raise ValueError("mesh array shapes are invalid")
    if not np.isfinite(v).all() or not np.isfinite(n).all() or not np.isfinite(c).all() or np.any(np.linalg.norm(n,axis=1) < 1e-8) or np.any((c < 0) | (c > 1)): raise ValueError("mesh vertices, normals, or colors are invalid")
    if not np.issubdtype(f.dtype,np.integer) or np.any(f < 0) or np.any(f >= len(v)) or np.any(f[:,0] == f[:,1]) or np.any(f[:,1] == f[:,2]) or np.any(f[:,0] == f[:,2]): raise ValueError("mesh indices are invalid")
    area=np.linalg.norm(np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]]),axis=1)
    if np.any(~np.isfinite(area)) or np.any(area <= 1e-10): raise ValueError("mesh has degenerate triangles")
    with np.errstate(over="ignore", invalid="ignore"):
        v,n,c,f=v.astype("<f4"),n.astype("<f4"),c.astype("<f4"),f.astype("<u4")
    if not np.isfinite(v).all() or not np.isfinite(n).all() or not np.isfinite(c).all():
        raise ValueError("mesh cannot be represented as finite Float32 values")
    area=np.linalg.norm(np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]]),axis=1)
    if np.any(~np.isfinite(area)) or np.any(area <= 1e-10) or np.any(np.linalg.norm(n,axis=1) < 1e-8):
        raise ValueError("mesh degenerates after Float32 conversion")
    payload={"schema":"isekai.mesh-viewer","version":1,"name":name,"vertices":len(v),"triangles":len(f),"positionsBase64":base64.b64encode(v.tobytes()).decode(),"normalsBase64":base64.b64encode(n.tobytes()).decode(),"colorsBase64":base64.b64encode(c.tobytes()).decode(),"indicesBase64":base64.b64encode(f.tobytes()).decode(),"fovDegrees":49.1,"sourceHashes":{"meshNpZ":digest(source),"positions":hashlib.sha256(v.tobytes()).hexdigest(),"faces":hashlib.sha256(f.tobytes()).hexdigest()},"rawNote":"三角形メッシュ。切断面は蓋なし。"}
    if view_config: payload["viewConfig"]=view_config
    if focus_views: payload["focusViews"]=focus_views
    output.parent.mkdir(parents=True,exist_ok=True); output.write_text(json.dumps(payload,ensure_ascii=False,separators=(",",":"))); return payload

def shell_html(renderer: str) -> str:
    # Renderer source is intentionally inserted verbatim: this preserves its proven shader/atlas math.
    return '''<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}html,body{margin:0;height:100%;background:#211d22;color:#f7eee9;font:16px/1.45 system-ui,sans-serif}body{display:grid;grid-template-rows:auto 1fr}header{padding:10px 14px 7px}h1{font-size:21px;margin:0}.sub{margin:3px 0;color:#d8c6c1}.layout{min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:10px;padding:0 10px 10px}.stage{position:relative;min-height:420px}.layout>aside{min-height:0;overflow:auto}canvas{width:100%;height:100%;display:block;border-radius:11px;background:#b8b8b8;touch-action:none}.badge{position:absolute;left:8px;top:8px;background:#211d22dd;border-radius:5px;padding:5px 7px}.panel{background:#382f37;border:1px solid #5c4d58;border-radius:9px;padding:9px;margin-bottom:9px}.buttons{display:flex;gap:6px;flex-wrap:wrap}.label{font-size:12px;color:#dac7c2;margin:0 0 5px}button{font-size:14px;color:#fff4ed;background:#574650;border:1px solid #826c78;border-radius:6px;padding:8px 10px;cursor:pointer}button.active{background:#a44f58;border-color:#e3a096}#camera-readout{font-variant-numeric:tabular-nums;margin:8px 0}.hint,.facts{font-size:13px;color:#dac7c2}details{margin-top:8px}summary{cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;color:#c9dbd5}.error{background:#8b2932!important}@media(max-width:720px){header{padding:7px 10px 4px}h1{font-size:18px}.sub{font-size:12px}.layout{grid-template-columns:1fr;padding:0 6px 6px}.stage{height:52vh;min-height:300px}aside{display:grid;grid-template-columns:1fr;gap:6px}.layout>aside{overflow:visible}.panel{margin:0}.buttons{gap:4px}button{font-size:12px;padding:7px 8px}}</style></head><body><header><h1>半身・全身 形状診断</h1><p class="sub">ドラッグで回転。半身はGS中心をX=0で選別する人工切断（蓋なし）で、ガウシアンの裾は切断面を越える場合があります。</p></header><div class="layout"><main class="stage"><canvas id="view"></canvas><div id="status" class="badge">読み込み中…</div></main><aside><section class="panel" id="point-count-panel" hidden><p class="label">点数の比較（角度・塗りは共通）</p><div class="buttons"><button data-point-set="baseline">標準</button><button data-point-set="expanded">点数を増やす</button></div></section><section class="panel"><p class="label">表示する範囲（中央は両側に保持）</p><div class="buttons"><button data-half="screen-left">正面で画面左だけ（X≤0）</button><button data-half="screen-right">正面で画面右だけ（X≥0）</button><button data-half="all">全身</button></div></section><section class="panel"><div class="buttons"><button data-camera="0,0,1.5">正面</button><button data-camera="90,0,1.5">左</button><button data-camera="-90,0,1.5">右</button><button data-camera="180,0,1.5">背面</button><button data-camera="45,45,1.5">上から</button><button data-camera="45,-45,1.5">下から</button><button data-camera="45,0,1.5">45°</button><button data-camera="315,-45,1.5">斜め下315°</button><button data-camera="270,-20,1.5">脇下270°</button><button data-camera="90,-20,1.5">脇下90°</button></div><div id="camera-readout"></div><div class="buttons"><button id="toggle-mode">Rawを見る</button><button id="shape-mode">単色で形状確認</button><button id="toggle-coverage">塗り範囲</button><button id="auto">自動回転</button></div></section><section class="panel"><div class="buttons"><button id="copy-camera">角度をコピー</button><button id="capture">画面を保存</button></div></section><section class="panel facts"><details><summary>由来・診断</summary><div class="buttons"><button id="inspect">描画検査（CSS/バッファ/比率）</button><button id="capture-baseline">基準45°を保存</button></div><pre id="diagnostic">準備中…</pre></details></section></aside></div><script>window.__ALL_VIEW_INPUT__=__PAYLOAD__;</script><script>__RENDERER__</script><script>__RAW_ONLY_UI__</script></body></html>'''.replace("__RENDERER__",renderer.replace("</script","<\\/script")).replace("__RAW_ONLY_UI__",RAW_ONLY_UI)

def outer_html(default: dict, renderer: str, presets: list[dict] | None = None, default_preset_id: str | None = None) -> str:
    inner=shell_html(renderer)
    # Validation and decoded-image checks complete before any candidate GPU
    # context is created. The candidate is promoted only after its first frame.
    return (OUTER_TEMPLATE.read_text()
            .replace('__DEFAULT__',("null" if presets else json.dumps(default,ensure_ascii=False).replace('</','<\\/')))
            .replace('__PRESETS__',json.dumps(presets or [],ensure_ascii=False).replace('</','<\\/'))
            .replace('__DEFAULT_PRESET_ID__',json.dumps(default_preset_id,ensure_ascii=False))
            .replace('__SHELL__',json.dumps(inner,ensure_ascii=False).replace('</','<\\/'))
            .replace('__MESHSHELL__',json.dumps(shell_html(MESH_RENDERER.read_text()),ensure_ascii=False).replace('</','<\\/'))
            .replace('__LOADER__',LOADER.read_text().replace('</script','<\\/script')))

def build_catalog(spec_path: Path, output: Path, replace: bool = False):
    """Build data presets with the shared GS/mesh renderers; no run-specific UI."""
    spec = json.loads(spec_path.read_text())
    entries = spec.get("datasets")
    if not isinstance(entries, list) or not 1 <= len(entries) <= 12:
        raise ValueError("catalog requires 1..12 datasets")
    if output.exists() and any(output.iterdir()) and not replace:
        raise ValueError("refuse overwrite non-empty output; pass --replace")
    ids = [entry.get("id") for entry in entries]
    if any(not isinstance(key, str) or not re.fullmatch(r"[a-z][a-z0-9-]{0,60}", key) for key in ids) or len(set(ids)) != len(ids):
        raise ValueError("catalog dataset ids must be unique safe names")
    default_id = spec.get("default")
    if default_id not in ids: raise ValueError("catalog default is not a dataset")
    focus = validate_focus_views(spec.get("focusViews", []))
    view = spec.get("viewConfig", {"initialHalf":"all", "initialMode":"raw", "initialCamera":parse_camera("45,0,1.5")})
    output.mkdir(parents=True, exist_ok=True)
    presets, records = [], []
    for entry in entries:
        key, name = entry["id"], entry.get("name")
        if not isinstance(name, str) or not name.strip() or len(name) > 160: raise ValueError("catalog name is invalid")
        note = entry.get("note")
        if note is not None and (not isinstance(note, str) or len(note) > 600): raise ValueError("catalog note is invalid")
        source = Path(entry["source"]).resolve()
        source_hash = digest(source)
        if entry.get("expectedSha256", source_hash) != source_hash: raise ValueError("catalog source hash mismatch")
        filename = "default.paint.json" if key == default_id else key + (".mesh.json" if entry["kind"] == "mesh" else ".paint.json")
        target = output / filename
        if entry["kind"] == "mesh":
            data = export_mesh_npz(source, target, name, view, focus)
        elif entry["kind"] == "gs":
            data = export_raw_ply(source, target, name, view)
            if entry.get("capeMask"):
                data["capeMaskBase64"] = mask_base64(Path(entry["capeMask"]).resolve(), data["vertices"], data["vertices"])
            if focus: data["focusViews"] = focus
        else: raise ValueError("catalog kind must be gs or mesh")
        if note is not None: data["rawNote"] = note
        target.write_text(json.dumps(data, ensure_ascii=False, separators=(",",":")))
        presets.append({"id":key, "label":name, "data":data})
        records.append({"id":key, "kind":entry["kind"], "sourceSha256":source_hash,
                        "data":filename, "dataSha256":digest(target)})
    default = next(preset["data"] for preset in presets if preset["id"] == default_id)
    html = outer_html(default, RENDERER.read_text(), presets, default_id)
    if len(html.encode()) >= 10*1024*1024: raise ValueError("standalone HTML exceeds 10 MiB")
    (output/"index.html").write_text(html)
    receipt = {"schema":SCHEMA, "version":VERSION, "default": "default.paint.json",
               "defaultSha256":digest(output/"default.paint.json"), "defaultPresetId":default_id,
               "indexSha256":digest(output/"index.html"), "bytes":len(html.encode()),
               "catalogSha256":digest(spec_path), "datasets":records,
               "sourceFiles":{p.name:digest(p) for p in (Path(__file__),RENDERER,MESH_RENDERER,LOADER,OUTER_TEMPLATE)},
               "provenance":"Shared offline GS/triangle-mesh viewer; dataset geometry and provenance are separate from visual adoption."}
    (output/"build-receipt.json").write_text(json.dumps(receipt,indent=2)+"\n")
    return receipt

def main():
    p=argparse.ArgumentParser(); sub=p.add_subparsers(dest="cmd",required=True)
    e=sub.add_parser("export"); e.add_argument("--package",type=Path,required=True); e.add_argument("--output",type=Path,required=True); e.add_argument("--name")
    b=sub.add_parser("build"); b.add_argument("--package",type=Path,required=True); b.add_argument("--output",type=Path,required=True); b.add_argument("--name",default="今回の全周ペイント"); b.add_argument("--replace",action="store_true",help="explicitly replace the common output directory")
    r=sub.add_parser("build-raw-stage1"); r.add_argument("--old-ply",type=Path,required=True); r.add_argument("--new-ply",type=Path,required=True); r.add_argument("--output",type=Path,required=True); r.add_argument("--replace",action="store_true",help="explicitly replace generated common-viewer files")
    c=sub.add_parser("build-raw-comparison"); c.add_argument("--source-ply",type=Path,required=True); c.add_argument("--candidate-ply",type=Path,required=True); c.add_argument("--cape-mask",type=Path); c.add_argument("--focus-views",type=Path); c.add_argument("--old-ply",type=Path); c.add_argument("--output",type=Path,required=True); c.add_argument("--replace",action="store_true"); c.add_argument("--name",required=True)
    m=sub.add_parser("export-mesh"); m.add_argument("--mesh-npz",type=Path,required=True); m.add_argument("--output",type=Path,required=True); m.add_argument("--name",required=True); m.add_argument("--focus-views",type=Path)
    catalog=sub.add_parser("build-catalog"); catalog.add_argument("--catalog",type=Path,required=True); catalog.add_argument("--output",type=Path,required=True); catalog.add_argument("--replace",action="store_true")
    for command in (e, b, r, c, m):
        command.add_argument("--initial-half", choices=("all", "screen-left", "screen-right"), default="all")
        command.add_argument("--initial-mode", choices=("raw", "paint", "shape"), default="paint")
        command.add_argument("--initial-camera", type=parse_camera, default=parse_camera("45,0,1.5"), metavar="YAW,PITCH,RADIUS")
    a=p.parse_args()
    if a.cmd == "build-catalog":
        print(json.dumps(build_catalog(a.catalog.resolve(), a.output.resolve(), a.replace), indent=2)); return
    view_config={"initialHalf":a.initial_half,"initialMode":a.initial_mode,"initialCamera":a.initial_camera}
    if a.cmd=="export": export_package(a.package.resolve(),a.output.resolve(),a.name,view_config); return
    if a.cmd=="export-mesh": export_mesh_npz(a.mesh_npz.resolve(),a.output.resolve(),a.name,view_config,validate_focus_views(json.loads(a.focus_views.read_text())) if a.focus_views else None); return
    if a.cmd == "build-raw-comparison":
        if a.output.exists() and any(a.output.iterdir()) and not a.replace: raise SystemExit("refuse overwrite non-empty output; pass --replace only for the common output")
        a.output.mkdir(parents=True,exist_ok=True)
        views=validate_focus_views(json.loads(a.focus_views.read_text())) if a.focus_views else []
        new,prefix_hash=export_raw_comparison(a.source_ply.resolve(),a.candidate_ply.resolve(),a.output/"default.paint.json",a.name,a.cape_mask.resolve() if a.cape_mask else None,views,view_config)
        presets=[]
        if a.old_ply:
            old=export_raw_ply(a.old_ply.resolve(),a.output/"stage1-old.paint.json","旧GS：Stage-1",view_config); presets.append({"id":"old-stage1","label":old["name"],"data":old})
        presets.append({"id":"anatomy-repair","label":new["name"],"data":new})
        html=outer_html(new,RENDERER.read_text(),presets,"anatomy-repair")
        if len(html.encode())>=10*1024*1024: raise SystemExit("standalone HTML exceeds 10 MiB")
        (a.output/"index.html").write_text(html)
        source_files={p.name:digest(p) for p in (Path(__file__),RENDERER,MESH_RENDERER,LOADER,OUTER_TEMPLATE)}
        receipt={"schema":SCHEMA,"version":VERSION,"indexSha256":hashlib.sha256(html.encode()).hexdigest(),"bytes":len(html.encode()),"default":"default.paint.json","defaultSha256":digest(a.output/"default.paint.json"),"sourceFiles":source_files,"comparison":{"sourcePlySha256":digest(a.source_ply),"candidatePlySha256":digest(a.candidate_ply),"baselineRows":new["pointCountComparison"]["baselineCount"],"candidateRows":new["vertices"],"baselinePrefixRowBytesSha256":prefix_hash,"prefixExact":True},"provenance":"Candidate payload only; baseline selection reuses its exact candidate prefix rows. Raw inspection has no claim of untouched LGM.","license":"No third-party runtime code is bundled by the viewer generator."}
        (a.output/"build-receipt.json").write_text(json.dumps(receipt,indent=2)+"\n"); return
    if a.cmd == "build-raw-stage1":
        if a.output.exists() and any(a.output.iterdir()) and not a.replace:
            raise SystemExit("refuse overwrite non-empty output; pass --replace only for the common output")
        a.output.mkdir(parents=True, exist_ok=True)
        old = export_raw_ply(a.old_ply.resolve(), a.output.resolve()/"stage1-old.paint.json", "旧GS：線・陰影付き図から再構成", view_config)
        new = export_raw_ply(a.new_ply.resolve(), a.output.resolve()/"default.paint.json", "新GS：地色図から再構成", view_config)
        presets = [{"id":"old-stage1","label":old["name"],"data":old}, {"id":"new-stage1","label":new["name"],"data":new}]
        html = outer_html(new, RENDERER.read_text(), presets, "new-stage1")
        if len(html.encode()) >= 10*1024*1024: raise SystemExit("standalone HTML exceeds 10 MiB")
        (a.output/"index.html").write_text(html)
        source_files={p.name:digest(p) for p in (Path(__file__),RENDERER,MESH_RENDERER,LOADER,OUTER_TEMPLATE)}
        receipt={"schema":SCHEMA,"version":VERSION,"indexSha256":hashlib.sha256(html.encode()).hexdigest(),"bytes":len(html.encode()),"default":"default.paint.json","defaultSha256":digest(a.output/"default.paint.json"),"sourceFiles":source_files,"rawStage1":{"old":old["rawSourcePlySha256"],"new":new["rawSourcePlySha256"]},"provenance":"Stage-1 raw GS inspection only; original PLY hashes are embedded in both payloads.","license":"No third-party runtime code is bundled by the viewer generator."}
        (a.output/"build-receipt.json").write_text(json.dumps(receipt,indent=2)+"\n")
        return
    if a.output.exists() and any(a.output.iterdir()) and not a.replace:
        raise SystemExit("refuse overwrite non-empty output; pass --replace only for the common output")
    # --replace overwrites only these three generated files.  It never removes
    # a caller-supplied directory or its unrelated contents.
    a.output.mkdir(parents=True, exist_ok=True)
    default=export_package(a.package.resolve(),a.output.resolve()/"default.paint.json",a.name,view_config)
    html=outer_html(default,RENDERER.read_text())
    if len(html.encode())>=10*1024*1024: raise SystemExit("standalone HTML exceeds 10 MiB")
    (a.output/"index.html").write_text(html)
    source_files={p.name:digest(p) for p in (Path(__file__),RENDERER,MESH_RENDERER,LOADER,OUTER_TEMPLATE)}
    receipt={"schema":SCHEMA,"version":VERSION,"indexSha256":hashlib.sha256(html.encode()).hexdigest(),"bytes":len(html.encode()),"default":"default.paint.json","defaultSha256":digest(a.output/"default.paint.json"),"sourceFiles":source_files,"provenance":"Project-local offline viewer; material source hashes are embedded in default.paint.json.","license":"No third-party runtime code is bundled by the viewer generator."}
    (a.output/"build-receipt.json").write_text(json.dumps(receipt,indent=2)+"\n")

if __name__=="__main__": main()
