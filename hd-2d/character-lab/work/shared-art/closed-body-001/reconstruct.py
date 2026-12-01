#!/usr/bin/env python3
"""Create direct and connected closed occupancy meshes from a 14-field LGM PLY."""
from __future__ import annotations
import argparse, hashlib, json, re
from pathlib import Path
from time import perf_counter
import numpy as np
import open3d as o3d
import trimesh
from scipy.ndimage import binary_closing, gaussian_filter, label
from scipy.spatial import cKDTree
from skimage.draw import line_nd
from skimage.measure import marching_cubes
from skimage.morphology import ball, remove_small_objects

C0 = .28209479177387814
FIELDS = ("x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity",
          "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3")

def sha256(path: Path) -> str: return hashlib.sha256(path.read_bytes()).hexdigest()
def sig(x): return 1 / (1 + np.exp(-x.astype(np.float64)))

def read_ply(path: Path) -> np.ndarray:
    blob = path.read_bytes(); header, body = blob.split(b"end_header\n", 1)
    count = int(re.search(rb"element vertex (\d+)", header).group(1))
    fields = tuple(value.decode() for value in re.findall(rb"property float (\w+)", header))
    if fields != FIELDS: raise ValueError(f"Expected 14-field LGM PLY, received {fields}")
    data = np.frombuffer(body, "<f4")
    if len(data) != count * len(FIELDS): raise ValueError("PLY payload length mismatch")
    return data.reshape(count, len(FIELDS)).copy()

def rotations(q: np.ndarray) -> np.ndarray:
    q = q.astype(float); q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-9)
    w,x,y,z = q.T; r = np.empty((len(q),3,3))
    r[:,0,0]=1-2*(y*y+z*z); r[:,0,1]=2*(x*y-z*w); r[:,0,2]=2*(x*z+y*w)
    r[:,1,0]=2*(x*y+z*w); r[:,1,1]=1-2*(x*x+z*z); r[:,1,2]=2*(y*z-x*w)
    r[:,2,0]=2*(x*z-y*w); r[:,2,1]=2*(y*z+x*w); r[:,2,2]=1-2*(x*x+y*y)
    return r

def raster(rows, resolution, opacity_min, max_scale):
    scales = np.exp(rows[:,7:10]); keep = (sig(rows[:,6]) >= opacity_min) & (scales.max(1) <= max_scale)
    chosen = rows[keep]
    if len(chosen) < 64: raise ValueError("Fewer than 64 active Gaussian centres")
    points = chosen[:,:3].astype(float); colors = np.clip(chosen[:,3:6]*C0+.5,0,1)
    lower, upper = points.min(0)-.035, points.max(0)+.035
    spacing = float((upper-lower).max()/(resolution-1)); dims = np.ceil((upper-lower)/spacing).astype(int)+1
    field = np.zeros(tuple(dims),np.float32); floor = spacing*.7
    for mean,op,scale,rotation in zip(points,sig(chosen[:,6]),np.maximum(np.exp(chosen[:,7:10]),floor),rotations(chosen[:,10:14])):
        cov = rotation@np.diag(scale*scale)@rotation.T; spread=np.sqrt(np.maximum(np.diag(cov),1e-12))
        lo=np.maximum(0,np.floor((mean-3*spread-lower)/spacing).astype(int)); hi=np.minimum(dims-1,np.ceil((mean+3*spread-lower)/spacing).astype(int))
        indices=[np.arange(lo[i],hi[i]+1) for i in range(3)]; grid=np.stack(np.meshgrid(*indices,indexing="ij"),-1)*spacing+lower
        local=(grid-mean)@rotation; value=(op*np.exp(-.5*np.square(local/scale).sum(-1))).astype(np.float32)
        target=field[lo[0]:hi[0]+1,lo[1]:hi[1]+1,lo[2]:hi[2]+1]; np.maximum(target,value,out=target)
    return gaussian_filter(field,.55),lower,spacing,points,colors

def colors_at(vertices,points,colors):
    distance,idx=cKDTree(points).query(vertices,k=min(6,len(points))); distance,idx=np.atleast_2d(distance),np.atleast_2d(idx)
    if len(distance)!=len(vertices): distance,idx=distance.T,idx.T
    weight=1/np.maximum(distance,1e-4)**2
    return ((colors[idx]*weight[...,None]).sum(1)/weight.sum(1,keepdims=True)).astype(np.float32)

def make_mesh(volume,origin,spacing,level,points,colors,target_faces):
    vertices,faces,_,_=marching_cubes(volume.astype(np.float32),level=level,spacing=(spacing,)*3,allow_degenerate=False); vertices+=origin
    mesh=trimesh.Trimesh(vertices,faces,process=False); mesh=max(mesh.split(only_watertight=False),key=lambda item:len(item.faces))
    if len(mesh.faces)>target_faces:
        # trimesh delegates this operation to an optional package that is not
        # present in the pinned environment.  Open3D is already part of the
        # reconstruction runtime.
        o3_mesh=o3d.geometry.TriangleMesh(
            o3d.utility.Vector3dVector(mesh.vertices),
            o3d.utility.Vector3iVector(mesh.faces))
        simplified=o3_mesh.simplify_quadric_decimation(target_faces)
        mesh=trimesh.Trimesh(np.asarray(simplified.vertices),
                              np.asarray(simplified.triangles),process=False)
    if mesh.volume<0: mesh.faces=mesh.faces[:,[0,2,1]]
    return mesh,colors_at(np.asarray(mesh.vertices),points,colors)

def save(prefix,mesh,colors):
    vertices=np.asarray(mesh.vertices,np.float32); faces=np.asarray(mesh.faces,np.int32)
    np.savez_compressed(prefix.with_suffix(".npz"),vertices=vertices,faces=faces,colors=colors)
    output=o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(vertices),o3d.utility.Vector3iVector(faces))
    output.vertex_colors=o3d.utility.Vector3dVector(colors); output.compute_vertex_normals()
    if not o3d.io.write_triangle_mesh(str(prefix.with_suffix(".ply")),output,write_vertex_normals=True,write_vertex_colors=True): raise RuntimeError("PLY export failed")
    return {"vertices":len(vertices),"faces":len(faces),"plySha256":sha256(prefix.with_suffix(".ply")),"npzSha256":sha256(prefix.with_suffix(".npz"))}

def topology(mesh,points):
    faces=np.asarray(mesh.faces); edge=np.sort(np.vstack((faces[:,[0,1]],faces[:,[1,2]],faces[:,[2,0]])),axis=1); _,count=np.unique(edge,axis=0,return_counts=True)
    legacy=o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(mesh.vertices),o3d.utility.Vector3iVector(faces)); scene=o3d.t.geometry.RaycastingScene(); scene.add_triangles(o3d.t.geometry.TriangleMesh.from_legacy(legacy))
    distance=scene.compute_distance(o3d.core.Tensor(points.astype(np.float32))).numpy()
    return {
        "watertight": legacy.is_watertight(),
        "edgeWatertight": bool(mesh.is_watertight),
        "selfIntersecting": legacy.is_self_intersecting(),
        "vertexManifold": legacy.is_vertex_manifold(),
        "components": len(mesh.split(only_watertight=False)),
        "boundaryEdges": int((count == 1).sum()),
        "nonManifoldEdges": int((count > 2).sum()),
        "area": float(mesh.area),
        "volume": float(mesh.volume),
        "sourceDistance": {"mean": float(distance.mean()), "p95": float(np.quantile(distance, .95)),
                           "max": float(distance.max())},
    }

def connect(mask,radius,limit):
    result=remove_small_objects(binary_closing(mask,structure=ball(radius)),min_size=12); before=label(result)[1]; bridges=0
    while True:
        tags,count=label(result)
        if count<2: break
        ids=sorted(range(1,count+1),key=lambda value:int((tags==value).sum()),reverse=True); base=np.argwhere(tags==ids[0]); other=np.argwhere(np.isin(tags,ids[1:]))
        d,near=cKDTree(base).query(other); candidate=int(d.argmin())
        if d[candidate]>limit: break
        result[tuple(line_nd(other[candidate],base[near[candidate]],endpoint=True))]=True; result=binary_closing(result,structure=ball(1)); bridges+=1
    return result,{"componentsAfterClosing":int(before),"shortBridgesAdded":bridges,"componentsAfterBridging":int(label(result)[1])}

def projection_metrics(raw,closed):
    out={}
    for axis,name in enumerate(("x","y","z")):
        a,b=raw.max(axis=axis)>0,closed.max(axis=axis)>0; union=a|b
        out[name]={"iou":float((a&b).sum()/max(1,union.sum())),"newPixels":int((b&~a).sum()),"lostPixels":int((a&~b).sum())}
    return out

def empty_space(raw, closed):
    """Report how much pre-existing air survives the small envelope operation."""
    original = ~raw
    retained = original & ~closed
    labels, count = label(retained)
    border = np.zeros_like(retained, bool)
    border[[0,-1],:,:]=True; border[:,[0,-1],:]=True; border[:,:,[0,-1]]=True
    exterior = np.isin(labels, np.unique(labels[border]))
    return {"rawEmptyVoxels":int(original.sum()),"retainedEmptyVoxels":int(retained.sum()),
            "retainedFraction":float(retained.sum()/max(1,original.sum())),
            "filledRawEmptyVoxels":int((original & closed).sum()),
            "retainedExteriorAirVoxels":int((retained & exterior).sum()),
            "retainedEnclosedAirComponents":int(max(0,count-len(np.unique(labels[border]))+1))}

def run(ply,output,resolution,level,close_radius,bridge,target_faces,opacity_min,max_scale,views):
    if output.exists(): raise FileExistsError(output)
    started=perf_counter(); rows=read_ply(ply); field,origin,spacing,points,colors=raster(rows,resolution,opacity_min,max_scale)
    raw=field>=level; closed,closure=connect(raw,close_radius,bridge); output.mkdir(parents=True)
    base_mesh,base_colors=make_mesh(field,origin,spacing,level,points,colors,target_faces); closed_mesh,closed_colors=make_mesh(closed,origin,spacing,.5,points,colors,target_faces)
    view_hashes={path.name:sha256(path) for path in sorted(views.glob("*.png"))} if views else {}
    receipt={"schema":"isekai.closed-body-envelope-v1","source":{"path":str(ply),"sha256":sha256(ply),"rows":len(rows)},"parameters":{"resolution":resolution,"level":level,"opacityMin":opacity_min,"maxScale":max_scale,"voxelSpacing":spacing,"closingRadiusVoxels":close_radius,"shortBridgeLimitVoxels":bridge,"targetFaces":target_faces,"views":{"path":str(views) if views else None,"hashes":view_hashes}},"outputs":{"occupancy":save(output/"occupancy",base_mesh,base_colors),"closed":save(output/"closed",closed_mesh,closed_colors)},"metrics":{"occupancy":topology(base_mesh,points),"closed":topology(closed_mesh,points),"silhouette":{"occupancyVsClosed":projection_metrics(raw,closed)},"voidPreservation":empty_space(raw,closed),"closure":closure,"changedVoxels":int((raw!=closed).sum()),"seconds":perf_counter()-started},"qualifications":["closed is a GS-supported low-resolution envelope and has no learned human anatomy prior","only components closer than shortBridgeLimitVoxels are bridged","silhouette metrics compare voxel occupancy projections, not input-image masks"]}
    (output/"receipt.json").write_text(json.dumps(receipt,indent=2)+"\n"); return receipt

def main():
    parser=argparse.ArgumentParser(description=__doc__); parser.add_argument("--ply",type=Path,required=True); parser.add_argument("--output",type=Path,required=True); parser.add_argument("--views",type=Path)
    parser.add_argument("--resolution",type=int,default=144); parser.add_argument("--level",type=float,default=.10); parser.add_argument("--close-radius",type=int,default=2); parser.add_argument("--short-bridge",type=int,default=5); parser.add_argument("--target-faces",type=int,default=40000); parser.add_argument("--opacity-min",type=float,default=.08); parser.add_argument("--max-scale",type=float,default=.035)
    a=parser.parse_args(); print(json.dumps(run(a.ply.resolve(),a.output.resolve(),a.resolution,a.level,a.close_radius,a.short_bridge,a.target_faces,a.opacity_min,a.max_scale,a.views),indent=2))
if __name__=="__main__": main()
