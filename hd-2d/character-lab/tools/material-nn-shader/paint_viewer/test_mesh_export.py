import importlib.util
import json
import tempfile
from pathlib import Path
import numpy as np

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("paint_build",HERE/"build_paint_viewer.py")
build=importlib.util.module_from_spec(spec);spec.loader.exec_module(build)
with tempfile.TemporaryDirectory() as tmp:
    d=Path(tmp); mesh=d/"mesh.npz"; out=d/"mesh.json"
    valid=dict(vertices=np.array([[0,0,0],[1,0,0],[0,1,0]],np.float64),faces=np.array([[0,1,2]],np.uint32),normals=np.array([[0,0,1]]*3,np.float64),colors=np.array([[1,0,0]]*3,np.float64))
    np.savez(mesh,**valid)
    result=build.export_mesh_npz(mesh,out,"mesh")
    assert result["schema"]=="isekai.mesh-viewer" and result["vertices"]==3 and result["triangles"]==1
    for changes in [
        {"normals":np.zeros((3,3))},
        {"faces":np.array([[0,1,3]])},
        {"faces":np.array([[0,0,2]])},
        {"colors":np.full((3,3),2.)},
        {"normals":np.full((3,3),1e100)},
        {"vertices":np.array([[1e9,0,0],[1e9+1,0,0],[1e9,1,0]])},
    ]:
        np.savez(mesh,**(valid|changes))
        try: build.export_mesh_npz(mesh,out,"bad")
        except ValueError: pass
        else: raise AssertionError(f"accepted malformed mesh: {changes.keys()}")
    np.savez(mesh,**valid)
    catalog=d/"catalog.json"
    catalog.write_text(json.dumps({"default":"mesh-after","datasets":[{"id":"mesh-after","kind":"mesh","name":"Mesh","source":str(mesh),"expectedSha256":build.digest(mesh)}]}))
    receipt=build.build_catalog(catalog,d/"viewer")
    assert receipt["defaultPresetId"]=="mesh-after"
    assert set(receipt["sourceFiles"])=={"build_paint_viewer.py","renderer.js","mesh_renderer.js","loader.js","outer.template.html"}
    assert receipt["bytes"]<10*1024*1024
    assert receipt["datasets"][0]["sourceSha256"]==build.digest(mesh)
    try: build.build_catalog(catalog,d/"viewer")
    except ValueError: pass
    else: raise AssertionError("nonempty output overwritten without explicit replace")
print("mesh export/catalog PASS: geometry, Float32 collapse/overflow, provenance, overwrite protection")
