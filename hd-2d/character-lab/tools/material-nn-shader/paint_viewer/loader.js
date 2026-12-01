/* Offline paint-viewer loader. Embedded verbatim by build_paint_viewer.py. */
((root) => {
  "use strict";

  const IMAGE_KEYS = ["hairAtlas", "capeAtlas", "hairCoverage", "capeCoverage"];
  const HASH_KEYS = ["geometry", "pointAttributes", "manifest", ...IMAGE_KEYS];

  function decodePointBytes(data, atobFn = root.atob) {
    const binary = atobFn(data.pointsBase64);
    const expected = data.vertices * data.pointStride * 4;
    if (binary.length !== expected) throw Error("点データの長さが不正です");
    const bytes = new Uint8Array(expected);
    for (let i = 0; i < expected; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Float32Array(bytes.buffer);
  }

  function finiteArray(value, length) {
    return Array.isArray(value) && value.length === length && value.every(Number.isFinite);
  }
  function bytes(value, count, Type, atobFn) { const s=atobFn(value), a=new Uint8Array(s.length); for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i); if(a.byteLength!==count*Type.BYTES_PER_ELEMENT)throw Error("メッシュデータの長さが不正です"); return new Type(a.buffer); }
  function validateMesh(data, atobFn) {
    if (!data || data.schema !== "isekai.mesh-viewer" || data.version !== 1 || typeof data.name !== "string" || !data.name.trim() || data.name.length > 160 || !Number.isInteger(data.vertices) || data.vertices < 3 || data.vertices > 2_000_000 || !Number.isInteger(data.triangles) || data.triangles < 1 || data.triangles > 4_000_000 || !Number.isFinite(data.fovDegrees) || data.fovDegrees < 1 || data.fovDegrees > 179) throw Error("メッシュ設定が不正です");
    if (!data.sourceHashes || ["meshNpZ", "positions", "faces"].some((key) => typeof data.sourceHashes[key] !== "string" || !/^[a-f0-9]{64}$/.test(data.sourceHashes[key]))) throw Error("メッシュの出自が不正です");
    if (data.rawNote !== undefined && (typeof data.rawNote !== "string" || data.rawNote.length > 600)) throw Error("メッシュ説明が不正です");
    if (data.viewConfig !== undefined) {
      const config = data.viewConfig, camera = config?.initialCamera;
      if (!config || !["all", "screen-left", "screen-right"].includes(config.initialHalf)
        || !["raw", "paint", "shape"].includes(config.initialMode) || !camera
        || !finiteArray([camera.yaw, camera.pitch, camera.radius], 3) || camera.radius <= 0
        || !finiteArray(camera.target, 3)) throw Error("メッシュの初期表示が不正です");
    }
    for(const key of ["positionsBase64","normalsBase64","colorsBase64","indicesBase64"])if(typeof data[key]!=="string"||!/^[A-Za-z0-9+/]+={0,2}$/.test(data[key]))throw Error("メッシュデータが不正です");
    const p=bytes(data.positionsBase64,data.vertices*3,Float32Array,atobFn),n=bytes(data.normalsBase64,data.vertices*3,Float32Array,atobFn),c=bytes(data.colorsBase64,data.vertices*3,Float32Array,atobFn),f=bytes(data.indicesBase64,data.triangles*3,Uint32Array,atobFn);
    for(let i=0;i<p.length;i++)if(!Number.isFinite(p[i])||!Number.isFinite(n[i])||c[i]<0||c[i]>1||!Number.isFinite(c[i]))throw Error("メッシュ属性が不正です");
    for(let i=0;i<data.vertices;i++)if(Math.hypot(n[i*3],n[i*3+1],n[i*3+2])<1e-8)throw Error("メッシュ法線が不正です");
    for(let i=0;i<f.length;i+=3){let a=f[i],b=f[i+1],d=f[i+2];if(a>=data.vertices||b>=data.vertices||d>=data.vertices||a===b||b===d||a===d)throw Error("メッシュ索引が不正です");let ax=p[b*3]-p[a*3],ay=p[b*3+1]-p[a*3+1],az=p[b*3+2]-p[a*3+2],bx=p[d*3]-p[a*3],by=p[d*3+1]-p[a*3+1],bz=p[d*3+2]-p[a*3+2];if(Math.hypot(ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx)<=1e-10)throw Error("メッシュ三角形が不正です");}
    if(data.focusViews!==undefined){if(!Array.isArray(data.focusViews)||data.focusViews.length>12)throw Error("注目視点が不正です");for(const v of data.focusViews)if(!v||typeof v.label!=="string"||!v.label.trim()||v.label.length>80||!finiteArray([v.yaw,v.pitch,v.radius],3)||v.radius<=0||!finiteArray(v.target,3))throw Error("注目視点が不正です");} return data;
  }

  function validate(data, atobFn = root.atob) {
    if (data?.schema === "isekai.mesh-viewer") return validateMesh(data, atobFn);
    if (!data || data.schema !== "isekai.paint-viewer" || data.version !== 1) {
      throw Error("対応していないスキーマです");
    }
    if (typeof data.name !== "string" || !data.name.trim() || data.name.length > 160) {
      throw Error("データ名が不正です");
    }
    if (!Number.isInteger(data.vertices) || data.vertices < 1 || data.vertices > 2_000_000 || data.pointStride !== 18) {
      throw Error("点数またはストライドが不正です");
    }
    if (typeof data.pointsBase64 !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(data.pointsBase64)) {
      throw Error("点データはBase64である必要があります");
    }
    const points = decodePointBytes(data, atobFn);
    for (let row = 0; row < data.vertices; row += 1) {
      const offset = row * data.pointStride;
      for (let column = 0; column < data.pointStride; column += 1) {
        if (!Number.isFinite(points[offset + column])) throw Error("点データに非有限値があります");
      }
      const material = points[offset + 14];
      if (!Number.isInteger(material) || (material !== 0 && material !== 1 && material !== 2)) {
        throw Error("materialが不正です");
      }
      if (Math.hypot(points[offset + 10], points[offset + 11], points[offset + 12], points[offset + 13]) < 0.00001) {
        throw Error("quaternionが不正です");
      }
      if (Math.abs(points[offset + 7]) > 30 || Math.abs(points[offset + 8]) > 30 || Math.abs(points[offset + 9]) > 30) {
        throw Error("log scaleが不正です");
      }
    }
    if (!Number.isFinite(data.fovDegrees) || data.fovDegrees < 1 || data.fovDegrees > 179) throw Error("FOVが不正です");
    if (data.pointCountComparison !== undefined) {
      const value = data.pointCountComparison;
      if (!value || !Number.isInteger(value.baselineCount) || value.baselineCount < 1 || value.baselineCount >= data.vertices
        || typeof value.baselineLabel !== "string" || value.baselineLabel.length > 80
        || typeof value.expandedLabel !== "string" || value.expandedLabel.length > 80) throw Error("点数比較設定が不正です");
    }
    if (data.capeMaskBase64 !== undefined) {
      if (typeof data.capeMaskBase64 !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(data.capeMaskBase64)) throw Error("ケープマスクが不正です");
      const mask = atobFn(data.capeMaskBase64);
      if (mask.length !== data.vertices) throw Error("ケープマスクの長さが不正です");
      for (let i = 0; i < mask.length; i += 1) if (mask.charCodeAt(i) !== 0 && mask.charCodeAt(i) !== 1) throw Error("ケープマスクの値が不正です");
    }
    if (data.rawNote !== undefined && (typeof data.rawNote !== "string" || data.rawNote.length > 600)) throw Error("RAW説明が不正です");
    if (data.focusViews !== undefined) {
      if (!Array.isArray(data.focusViews) || data.focusViews.length > 12) throw Error("注目視点が不正です");
      for (const view of data.focusViews) if (!view || typeof view.label !== "string" || !view.label.trim() || view.label.length > 80
        || !finiteArray([view.yaw, view.pitch, view.radius], 3) || view.radius <= 0 || !finiteArray(view.target, 3)) throw Error("注目視点が不正です");
    }
    if (data.viewConfig !== undefined) {
      const config = data.viewConfig;
      const camera = config?.initialCamera;
      if (!config || !["all", "screen-left", "screen-right"].includes(config.initialHalf)
        || !["raw", "paint", "shape"].includes(config.initialMode)
        || !camera || !finiteArray([camera.yaw, camera.pitch, camera.radius], 3) || camera.radius <= 0
        || !finiteArray(camera.target, 3)) throw Error("初期表示設定が不正です");
    }
    if (data.rawOnly !== undefined && typeof data.rawOnly !== "boolean") throw Error("rawOnly設定が不正です");
    if (data.rawOnly) {
      if (typeof data.rawSourcePlySha256 !== "string" || !/^[a-f0-9]{64}$/.test(data.rawSourcePlySha256)
        || data.rawSourcePlySha256 !== data.hashes?.geometry) throw Error("RAW元PLYの証明が不正です");
      for (let row = 0; row < data.vertices; row += 1) {
        const offset = row * data.pointStride;
        if (points[offset + 14] !== 0 || points[offset + 4] !== points[offset + 15]
          || points[offset + 5] !== points[offset + 16] || points[offset + 6] !== points[offset + 17]) {
          throw Error("RAW専用の色・material対応が不正です");
        }
      }
    }
    const hair = data.charts?.hair;
    const cape = data.charts?.cape;
    if (!hair || !cape || !Number.isFinite(hair.y_min) || !Number.isFinite(hair.y_max) || hair.y_max <= hair.y_min
      || !finiteArray(hair.center_xz, 2) || !finiteArray(hair.radii_xz, 2) || hair.radii_xz.some((value) => value <= 0)
      || !Number.isFinite(cape.y_min) || !Number.isFinite(cape.y_max) || cape.y_max <= cape.y_min) {
      throw Error("チャートが不正です");
    }
    for (const key of IMAGE_KEYS) {
      if (typeof data.images?.[key] !== "string" || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(data.images[key])) {
        throw Error("PNGデータURLのみ使用できます");
      }
    }
    if (!data.hashes || HASH_KEYS.some((key) => typeof data.hashes[key] !== "string" || !/^[a-f0-9]{64}$/.test(data.hashes[key]))) {
      throw Error("ハッシュが不正です");
    }
    return data;
  }

  function decodeImage(url, ImageCtor) {
    return new Promise((resolve, reject) => {
      const image = new ImageCtor();
      image.onload = () => image.naturalWidth > 0 && image.naturalHeight > 0
        ? resolve()
        : reject(Error("PNGのサイズが不正です"));
      image.onerror = () => reject(Error("PNGを復号できません"));
      image.src = url;
    });
  }

  function create(options) {
    const document = options.document;
    const ImageCtor = options.Image;
    const shell = options.shell;
    const meshShell = options.meshShell;
    const defaultData = options.defaultData;
    const timeoutMs = options.timeoutMs ?? 15_000;
    const stage = document.getElementById("stage");
    const dataset = document.getElementById("dataset");
    const message = document.getElementById("message");
    const picker = document.getElementById("open");
    const reset = document.getElementById("reset");
    const presetButtons = document.getElementById("preset-buttons");
    const presets = Array.isArray(options.presets) ? options.presets : [];
    let activeFrame = null;
    let activeData = null;
    let candidateFrame = null;
    let generation = 0;

    const setActivePreset = (id) => presetButtons?.querySelectorAll?.("button").forEach((button) =>
      button.classList.toggle("active", button.dataset.preset === id));
    if (presetButtons) for (const preset of presets) {
      if (!preset || typeof preset.id !== "string" || typeof preset.label !== "string" || !preset.data) continue;
      const button = document.createElement("button");
      button.dataset.preset = preset.id;
      button.textContent = preset.label;
      button.onclick = async () => { if (await loadPreset(preset.id)) setActivePreset(preset.id); };
      presetButtons.appendChild(button);
    }

    const setMessage = (text) => { message.textContent = text; };
    const rendererFor = (frame) => frame?.contentWindow?.__allViewPaint;
    const disposeFrame = (frame) => {
      if (!frame) return;
      try { rendererFor(frame)?.dispose?.(); } catch (_) { /* detached/failed candidate */ }
      frame.remove();
    };
    const abandonCandidate = () => {
      if (candidateFrame) disposeFrame(candidateFrame);
      candidateFrame = null;
    };
    const stale = (request) => request !== generation;
    const waitWithTimeout = (promise, label) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error(`${label}がタイムアウトしました`)), timeoutMs);
      Promise.resolve(promise).then(
        (value) => { clearTimeout(timer); resolve(value); },
        (error) => { clearTimeout(timer); reject(error); },
      );
    });
    const begin = () => {
      generation += 1;
      abandonCandidate();
      return generation;
    };

    async function transact(data, request = begin()) {
      try {
        validate(data, options.atob);
        if (data.schema !== "isekai.mesh-viewer") await Promise.all(IMAGE_KEYS.map((key) => waitWithTimeout(decodeImage(data.images[key], ImageCtor), "PNGの復号")));
        if (stale(request)) return false;

        const frame = document.createElement("iframe");
        frame.title = "全方向ペイント描画";
        frame.className = "candidate";
        candidateFrame = frame;
        const loaded = new Promise((resolve, reject) => {
          // Safari may emit an initial about:blank load when an iframe is
          // inserted. Ignore it: only the srcdoc document exposes our API.
          frame.onload = () => { if (rendererFor(frame)) resolve(); };
          frame.onerror = () => reject(Error("描画フレームを読み込めません"));
        });
        frame.srcdoc = (data.schema === "isekai.mesh-viewer" ? meshShell : shell).replace("__PAYLOAD__", JSON.stringify(data).replace(/</g, "\\u003c"));
        stage.appendChild(frame);
        await waitWithTimeout(loaded, "描画フレームの読み込み");
        if (stale(request)) { if (candidateFrame === frame) candidateFrame = null; disposeFrame(frame); return false; }
        const renderer = rendererFor(frame);
        if (!renderer?.ready || typeof renderer.setCamera !== "function") throw Error("描画APIを初期化できません");
        await waitWithTimeout(renderer.ready, "初回描画");
        if (stale(request)) { if (candidateFrame === frame) candidateFrame = null; disposeFrame(frame); return false; }

        // Capture the old renderer's latest view only after the candidate is ready,
        // then wait until that exact camera/half/mode has rendered in the candidate.
        const view = rendererFor(activeFrame)?.snapshot?.();
        if (view) {
          if (typeof renderer.setViewState !== "function") throw Error("表示状態復元APIを初期化できません");
          const retained = {camera:view.camera,half:view.half,mode:view.mode,coverage:view.coverage};
          if (view.cape !== undefined) retained.cape = view.cape;
          if (view.pointSet !== undefined) retained.pointSet = view.pointSet;
          await waitWithTimeout(renderer.setViewState(retained), "表示状態復元描画");
        }
        if (stale(request)) { if (candidateFrame === frame) candidateFrame = null; disposeFrame(frame); return false; }

        const oldFrame = activeFrame;
        frame.className = "active";
        activeFrame = frame;
        activeData = data;
        candidateFrame = null;
        dataset.textContent = data.name;
        setMessage("読み込みました");
        disposeFrame(oldFrame);
        return true;
      } catch (error) {
        if (!stale(request)) {
          abandonCandidate();
          setMessage(`読み込みませんでした: ${error?.message || error}`);
        }
        return false;
      }
    }

    async function load(data) {
      const request = begin();
      return transact(data, request);
    }

    async function loadPreset(id) {
      const preset = presets.find((item) => item?.id === id);
      return preset ? load(preset.data) : false;
    }

    async function loadFile(file) {
      const request = begin();
      try {
        const data = JSON.parse(await file.text());
        if (stale(request)) return false;
        return transact(data, request);
      } catch (error) {
        if (!stale(request)) setMessage(`読み込みませんでした: ${error?.message || error}`);
        return false;
      }
    }

    picker.onchange = (event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) void loadFile(file);
    };
    const defaultPresetId = options.defaultPresetId;
    reset.onclick = () => { void load(defaultData).then((ok) => { if (ok && defaultPresetId) setActivePreset(defaultPresetId); }); };

    const api = {
      load,
      loadPreset,
      loadFile,
      validate: (data) => validate(data, options.atob),
      snapshot: () => ({ dataset: activeData?.name ?? null, renderer: rendererFor(activeFrame)?.snapshot?.() ?? null }),
      dispose: () => { begin(); disposeFrame(activeFrame); activeFrame = null; activeData = null; },
    };
    void load(defaultData).then((ok) => { if (ok && defaultPresetId && presets.some((preset) => preset?.id === defaultPresetId && preset.data === defaultData)) setActivePreset(defaultPresetId); });
    return api;
  }

  root.PaintViewerLoader = { create, validate, decodePointBytes };
})(globalThis);
