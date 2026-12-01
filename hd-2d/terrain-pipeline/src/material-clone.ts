import { StandardMaterial } from "@babylonjs/core";

/** Clone scalar material state while retaining terrain-owned texture identity. */
export function cloneStandardMaterialWithSharedTextures(source: StandardMaterial, name: string): StandardMaterial {
  const diffuse = source.diffuseTexture, emissive = source.emissiveTexture;
  source.diffuseTexture = null; source.emissiveTexture = null;
  let clone: StandardMaterial;
  try { clone = source.clone(name); }
  finally { source.diffuseTexture = diffuse; source.emissiveTexture = emissive; }
  clone.diffuseTexture = diffuse; clone.emissiveTexture = emissive;
  clone.metadata = source.metadata;
  return clone;
}
