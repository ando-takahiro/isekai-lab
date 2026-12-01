#!/usr/bin/env python3
"""Local bounded neck/shoulder closing on the preserved Gaussian scalar field."""
from __future__ import annotations
import argparse,json,sys
from pathlib import Path
import numpy as np
import open3d as o3d
import trimesh
from scipy.ndimage import binary_closing,gaussian_filter
from skimage.morphology import ball
HERE=Path(__file__).resolve().parent;sys.path.insert(0,str(HERE));import gs_mesh_repair as common;import gaussian_mc

def main():
 p=argparse.ArgumentParser();p.add_argument('--source',type=Path,required=True);p.add_argument('--cape-mask',type=Path,required=True);p.add_argument('--field',type=Path,required=True);p.add_argument('--output',type=Path,required=True);p.add_argument('--radius',type=int,default=3);p.add_argument('--target-faces',type=int,default=48000);a=p.parse_args();a.output.mkdir(parents=True,exist_ok=False)
 z=np.load(a.field);field=z['field'].astype(np.float32);origin=z['origin'];spacing=float(z['spacing']);level=float(z['level'])
 ix=np.arange(field.shape[0])*spacing+origin[0];iy=np.arange(field.shape[1])*spacing+origin[1];iz=np.arange(field.shape[2])*spacing+origin[2];x,y,zv=np.meshgrid(ix,iy,iz,indexing='ij')
 neck=(np.abs(x)<.09)&(y>.19)&(y<.315)&(np.abs(zv)<.11);shoulders=(np.abs(x)>.055)&(np.abs(x)<.19)&(y>.075)&(y<.255)&(np.abs(zv)<.115);roi=neck|shoulders
 mask=field>=level;closed=binary_closing(mask,structure=ball(a.radius));added=closed&(~mask)&roi;augmented=field.copy();augmented[added]=np.maximum(augmented[added],level*1.35);smooth=gaussian_filter(augmented,.65);augmented[roi]=smooth[roi]
 rows=common.read_ply(a.source);cape=np.load(a.cape_mask,allow_pickle=False);keep=(common.sigmoid(rows[:,6])>=.08)&(np.exp(rows[:,7:10]).max(1)<=.035)&(~cape);points=rows[keep,:3];colors=common.base_rgb(rows[keep])
 mesh=gaussian_mc.mesh_from(augmented,origin,spacing,level,a.target_faces,points,colors);v,f,n=common.arrays(mesh);tm=trimesh.Trimesh(v,f,process=False);parts=sorted(tm.split(only_watertight=False),key=lambda q:len(q.faces),reverse=True);main=parts[0];faces=np.asarray(main.faces,np.int32)
 if main.volume<0:faces=faces[:,[0,2,1]]
 out=o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(np.asarray(main.vertices)),o3d.utility.Vector3iVector(faces));common.set_colors(out,points,colors);out.compute_vertex_normals();info=common.save_mesh(a.output/'after-local-close-main-outward',out);metrics=common.topology(out,points)
 receipt={'schema':'isekai.local-close-mc-v1','inputField':str(a.field),'parameters':{'radiusVoxels':a.radius,'worldRadius':a.radius*spacing,'smoothingSigmaVoxels':.65,'neckROI':{'absXMax':.09,'y':[.19,.315],'absZMax':.11},'shoulderROI':{'absX':[.055,.19],'y':[.075,.255],'absZMax':.115}},'addedVoxels':int(added.sum()),'outsideRoiScalarChanged':int(np.count_nonzero(augmented[~roi]!=field[~roi])),'inputComponents':len(parts),'discardedFaces':int(len(f)-len(main.faces)),'output':info,'metrics':metrics,'qualification':'Only scalar-field voxels in explicit neck/shoulder ROIs receive binary closing; final surface is smoothed MC, not boundary-edge triangulation. Global decimation means output vertices are not identity-preserved outside the ROI.'};(a.output/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt,indent=2))
if __name__=='__main__':main()
