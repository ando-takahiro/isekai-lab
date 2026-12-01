from __future__ import annotations
import json,sys,unittest
from pathlib import Path
import numpy as np
import open3d as o3d
HERE=Path(__file__).resolve().parent;sys.path.insert(0,str(HERE));import gs_mesh_repair as repair
ROOT=HERE.parents[4];SOURCE=ROOT/'hd-2d/character-lab/work/shared-art/master-013/implementation/official-run-001/branch-a-infer/branch-a-flat-inferred.ply';ART=ROOT/'.local/artifacts/material-gs-mesh-001'

def boundary(f):
 e=np.sort(np.vstack((f[:,[0,1]],f[:,[1,2]],f[:,[2,0]])),axis=1);return int((np.unique(e,axis=0,return_counts=True)[1]==1).sum())

class MeshRepairContracts(unittest.TestCase):
 def test_frozen_input(self):self.assertEqual(repair.sha256(SOURCE),repair.SOURCE_SHA256);self.assertEqual(len(repair.read_ply(SOURCE)),33511)
 def test_final_npz_contracts(self):
  for p in (ART/'final-r160-close2/before-main-outward.npz',ART/'final-local-close-r3/after-local-close-main-outward.npz'):
   z=np.load(p);self.assertEqual(z['vertices'].dtype,np.float32);self.assertEqual(z['faces'].dtype,np.int32);self.assertEqual(z['normals'].shape,z['vertices'].shape);self.assertEqual(z['colors'].shape,z['vertices'].shape);self.assertTrue(np.isfinite(z['vertices']).all());self.assertTrue(((z['colors']>=0)&(z['colors']<=1)).all());np.testing.assert_allclose(np.linalg.norm(z['normals'],axis=1),1,rtol=2e-4,atol=2e-4);self.assertEqual(boundary(z['faces']),0)
 def test_open3d_fill_holes_fixture(self):
  box=o3d.geometry.TriangleMesh.create_box();v=np.asarray(box.vertices);f=np.asarray(box.triangles)[1:];open_mesh=o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(v),o3d.utility.Vector3iVector(f));self.assertGreater(boundary(f),0);filled=o3d.t.geometry.TriangleMesh.from_legacy(open_mesh).fill_holes(2.0).to_legacy();self.assertEqual(boundary(np.asarray(filled.triangles)),0)
 def test_local_scalar_change_is_bounded(self):
  r=json.loads((ART/'final-local-close-r3/receipt.json').read_text());self.assertEqual(r['outsideRoiScalarChanged'],0);self.assertGreater(r['addedVoxels'],0);self.assertLess(r['parameters']['worldRadius'],.03)
if __name__=='__main__':unittest.main()
