#!/usr/bin/env python3
"""Anisotropic Gaussian occupancy -> Marching Cubes + bounded closing."""
from __future__ import annotations
import argparse,json,sys
from pathlib import Path
import numpy as np
import open3d as o3d
from scipy.ndimage import gaussian_filter,binary_closing
from skimage.measure import marching_cubes
from skimage.morphology import ball,remove_small_objects

HERE=Path(__file__).resolve().parent;sys.path.insert(0,str(HERE))
import gs_mesh_repair as common

def raster(rows, keep, resolution, level):
    p=rows[keep,:3].astype(np.float64);op=common.sigmoid(rows[keep,6]);sc=np.exp(rows[keep,7:10].astype(np.float64));rot=common.quat_matrices(rows[keep,10:14])
    pad=.025;bmin=p.min(0)-pad;bmax=p.max(0)+pad;spacing=float((bmax-bmin).max()/(resolution-1));dims=np.ceil((bmax-bmin)/spacing).astype(int)+1
    field=np.zeros(tuple(dims),np.float32);floor=spacing*.62;sc=np.maximum(sc,floor)
    for mean,opacity,scale,R in zip(p,op,sc,rot):
        cov=R@np.diag(scale*scale)@R.T;world_sigma=np.sqrt(np.maximum(np.diag(cov),1e-12));lo=np.maximum(0,np.floor((mean-3*world_sigma-bmin)/spacing).astype(int));hi=np.minimum(dims-1,np.ceil((mean+3*world_sigma-bmin)/spacing).astype(int))
        if np.any(hi<lo):continue
        ix=np.arange(lo[0],hi[0]+1);iy=np.arange(lo[1],hi[1]+1);iz=np.arange(lo[2],hi[2]+1)
        gx,gy,gz=np.meshgrid(ix,iy,iz,indexing='ij');world=np.stack((gx,gy,gz),-1)*spacing+bmin;local=(world-mean)@R
        d2=np.square(local/scale).sum(-1);value=(opacity*np.exp(-.5*d2)).astype(np.float32)
        target=field[lo[0]:hi[0]+1,lo[1]:hi[1]+1,lo[2]:hi[2]+1];np.maximum(target,value,out=target)
    return gaussian_filter(field,.55),bmin,spacing,p,common.base_rgb(rows[keep])

def mesh_from(volume,bmin,spacing,level,target_faces,points,colors):
    v,f,n,_=marching_cubes(volume,level=level,spacing=(spacing,spacing,spacing),allow_degenerate=False);v+=bmin
    mesh=o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(v),o3d.utility.Vector3iVector(f.astype(np.int32)));common.clean(mesh)
    if len(mesh.triangles)>target_faces:mesh=mesh.simplify_quadric_decimation(target_faces);common.clean(mesh)
    common.set_colors(mesh,points,colors);return mesh

def run(source,cape_mask,output,resolution,level,closing_radius,target_faces):
    if common.sha256(source)!=common.SOURCE_SHA256:raise ValueError('source SHA')
    rows=common.read_ply(source);cape=np.load(cape_mask,allow_pickle=False);scale=np.exp(rows[:,7:10]).max(1)
    keep=(common.sigmoid(rows[:,6])>=.08)&(scale<=.035)&(~cape)
    field,bmin,spacing,points,colors=raster(rows,keep,resolution,level);output.mkdir(parents=True,exist_ok=False)
    np.savez_compressed(output/'occupancy-field.npz',field=field.astype(np.float16),origin=bmin.astype(np.float32),spacing=np.float32(spacing),level=np.float32(level))
    before=mesh_from(field,bmin,spacing,level,target_faces,points,colors);before_info=common.save_mesh(output/'before-gaussian-mc',before);before_metrics=common.topology(before,points)
    mask=field>=level;closed=binary_closing(mask,structure=ball(closing_radius));closed=remove_small_objects(closed,min_size=12)
    after=mesh_from(closed.astype(np.float32),bmin,spacing,.5,target_faces,points,colors);after_info=common.save_mesh(output/'after-bounded-closing-mc',after);after_metrics=common.topology(after,points)
    receipt={'schema':'isekai.gaussian-occupancy-mc-v1','source':{'path':str(source),'sha256':common.SOURCE_SHA256,'rows':len(rows)},'capeMask':{'path':str(cape_mask),'rows':int(cape.sum())},'selection':{'points':int(keep.sum()),'opacityMin':.08,'maxScale':.035},'parameters':{'resolutionLongestAxis':resolution,'gridShape':list(field.shape),'spacing':spacing,'fieldSmoothingSigmaVoxels':.55,'isosurfaceLevel':level,'closingRadiusVoxels':closing_radius,'closingWorldRadius':closing_radius*spacing,'targetFaces':target_faces},'outputs':{'before':before_info,'after':after_info,'fieldSha256':common.sha256(output/'occupancy-field.npz')},'metrics':{'before':before_metrics,'after':after_metrics},'qualification':'Established Marching Cubes of anisotropic GS scalar occupancy; after uses bounded binary morphological closing, not analytic body primitives.'}
    (output/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n');return receipt

def main():
    p=argparse.ArgumentParser();p.add_argument('--source',type=Path,required=True);p.add_argument('--cape-mask',type=Path,required=True);p.add_argument('--output',type=Path,required=True);p.add_argument('--resolution',type=int,default=160);p.add_argument('--level',type=float,default=.10);p.add_argument('--closing-radius',type=int,default=2);p.add_argument('--target-faces',type=int,default=48000);a=p.parse_args();print(json.dumps(run(a.source.resolve(),a.cape_mask.resolve(),a.output.resolve(),a.resolution,a.level,a.closing_radius,a.target_faces),indent=2))
if __name__=='__main__':main()
