#!/usr/bin/env python3
"""Keep the actual main MC surface, orient it outward, and freeze final NPZ/PLY."""
from __future__ import annotations
import argparse,json,sys
from pathlib import Path
import numpy as np
import open3d as o3d
import trimesh
from scipy.spatial import cKDTree
HERE=Path(__file__).resolve().parent;sys.path.insert(0,str(HERE));import gs_mesh_repair as common

def finalize(path:Path,output:Path,source_points:np.ndarray):
    z=np.load(path);v=z['vertices'];f=z['faces'];c=z['colors'];tm=trimesh.Trimesh(v,f,process=False)
    parts=sorted(tm.split(only_watertight=False),key=lambda x:len(x.faces),reverse=True);main=parts[0]
    colors=c[cKDTree(v).query(main.vertices,k=1)[1]]
    faces=np.asarray(main.faces,np.int32);flipped=float(main.volume)<0
    if flipped:faces=faces[:,[0,2,1]]
    mesh=o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(np.asarray(main.vertices)),o3d.utility.Vector3iVector(faces));mesh.vertex_colors=o3d.utility.Vector3dVector(colors);mesh.compute_vertex_normals()
    info=common.save_mesh(output,mesh);metrics=common.topology(mesh,source_points)
    return {'input':str(path),'inputComponents':len(parts),'discardedFaces':int(len(f)-len(main.faces)),'flippedOutward':flipped,'output':info,'metrics':metrics}

def main():
    p=argparse.ArgumentParser();p.add_argument('--source',type=Path,required=True);p.add_argument('--cape-mask',type=Path,required=True);p.add_argument('--before',type=Path,required=True);p.add_argument('--after',type=Path,required=True);p.add_argument('--output',type=Path,required=True);a=p.parse_args();a.output.mkdir(parents=True,exist_ok=False)
    rows=common.read_ply(a.source);cape=np.load(a.cape_mask,allow_pickle=False);keep=(common.sigmoid(rows[:,6])>=.08)&(np.exp(rows[:,7:10]).max(1)<=.035)&(~cape);points=rows[keep,:3]
    receipt={'schema':'isekai.gaussian-mc-final-v1','sourceSha256':common.sha256(a.source),'before':finalize(a.before,a.output/'before-main-outward',points),'after':finalize(a.after,a.output/'after-main-outward',points),'qualification':'Largest connected actual MC component only; disconnected GS occupancy debris removed; negative winding flipped with geometry unchanged.'}
    (a.output/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt,indent=2))
if __name__=='__main__':main()
