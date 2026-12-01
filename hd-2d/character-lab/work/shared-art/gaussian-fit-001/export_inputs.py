"""Freeze semantic-mesh-004 as mesh-anchored Gaussian fitting input.

Run through Blender so the packed UV layers and corner attributes are read from
the actual reference scene.  The exported affine projections use top-down PNG
pixel coordinates.  A world point ``p`` projects as ``dot(u[:3], p) + u[3]``
and likewise for ``v``.  Pixel centres are integral coordinates, matching the
registration used to author the 627 px paint plates.

The exporter only reads the frozen semantic-mesh-004 files.  It refuses an
existing output directory because the receipt is intended to identify one
immutable fitting input.
"""

import argparse
import hashlib
import json
import math
import shutil
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector


VIEW_ORDER = ("front", "right", "back", "left", "front-right-40")
CARDINAL_VIEWS = VIEW_ORDER[:4]
DEFAULT_ORIGINAL = Path("hd-2d/character-lab/work/shared-art/master-001/candidate-002/hero-tpose-views-v2.png")
DEFAULT_CAPELESS = Path("hd-2d/character-lab/work/shared-art/avatar-001/inputs/capeless-body-views-v1.png")


def arguments():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--source-root", required=True, type=Path)
    parser.add_argument("--original", type=Path, default=DEFAULT_ORIGINAL)
    parser.add_argument("--capeless", type=Path, default=DEFAULT_CAPELESS)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1:])


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def coefficients(axis, location, scale, pixel_center):
    linear = axis * scale
    return [float(value) for value in (*linear, pixel_center - linear.dot(location))]


def projection(camera, center, name):
    offset = camera.location - center
    radius = abs(offset.y)
    positions = {
        "front": Vector((0, -radius, offset.z)),
        "right": Vector((radius, 0, offset.z)),
        "back": Vector((0, radius, offset.z)),
        "left": Vector((-radius, 0, offset.z)),
        "front-right-40": Vector((math.sin(math.radians(40)) * radius,
                                   -math.cos(math.radians(40)) * radius, offset.z)),
    }
    location = center + positions[name]
    rotation = (center - location).to_track_quat("-Z", "Y")
    orientation = rotation.to_matrix()
    pixels_per_unit = 627 / camera.data.ortho_scale
    return {
        "u": coefficients(orientation @ Vector((1, 0, 0)), location, pixels_per_unit, 313),
        "v": coefficients(orientation @ Vector((0, -1, 0)), location, pixels_per_unit, 313),
        "toward_camera": [float(value) for value in orientation @ Vector((0, 0, 1))],
        "location": [float(value) for value in location],
        "rotation_quaternion": [float(value) for value in rotation],
        "orthographic_scale": float(camera.data.ortho_scale),
    }


def export_mesh(character, destination):
    mesh = character.data
    if any(len(polygon.vertices) != 3 for polygon in mesh.polygons):
        raise RuntimeError("geometry_0 contains a non-triangle polygon")
    primary = mesh.uv_layers.get("Illustration Projected UV")
    secondary = mesh.uv_layers.get("Illustration Projected UV secondary")
    blend = mesh.color_attributes.get("Illustration projection blend")
    colors = mesh.color_attributes.get("Color")
    if not all((primary, secondary, blend, colors)):
        raise RuntimeError("projected UVs, projection blend, or fallback Color attribute is missing")
    if blend.domain != "CORNER" or colors.domain != "CORNER":
        raise RuntimeError("projection blend and fallback Color must be corner attributes")

    vertices = np.empty((len(mesh.vertices), 3), dtype=np.float32)
    normals = np.empty_like(vertices)
    normal_matrix = character.matrix_world.to_3x3().inverted().transposed()
    for index, vertex in enumerate(mesh.vertices):
        vertices[index] = character.matrix_world @ vertex.co
        normals[index] = (normal_matrix @ vertex.normal).normalized()

    triangle_count = len(mesh.polygons)
    triangles = np.empty((triangle_count, 3), dtype=np.int32)
    uv_primary = np.empty((triangle_count, 3, 2), dtype=np.float32)
    uv_secondary = np.empty_like(uv_primary)
    blend_values = np.empty((triangle_count, 3), dtype=np.float32)
    vertex_color = np.empty((triangle_count, 3, 3), dtype=np.float32)
    for polygon_index, polygon in enumerate(mesh.polygons):
        for corner_index, loop_index in enumerate(polygon.loop_indices):
            triangles[polygon_index, corner_index] = mesh.loops[loop_index].vertex_index
            uv_primary[polygon_index, corner_index] = primary.data[loop_index].uv
            uv_secondary[polygon_index, corner_index] = secondary.data[loop_index].uv
            blend_values[polygon_index, corner_index] = blend.data[loop_index].color[0]
            vertex_color[polygon_index, corner_index] = colors.data[loop_index].color[:3]

    arrays = {
        "vertices": vertices,
        "triangles": triangles,
        "normals": normals,
        "uv_primary": uv_primary,
        "uv_secondary": uv_secondary,
        "blend": blend_values,
        "vertex_color": vertex_color,
    }
    if not all(np.isfinite(value).all() for value in arrays.values() if value.dtype.kind == "f"):
        raise RuntimeError("mesh export contains non-finite float values")
    normal_lengths = np.linalg.norm(normals, axis=1)
    if not np.allclose(normal_lengths, 1.0, atol=2e-5):
        raise RuntimeError("world-space normals are not unit length")
    np.savez_compressed(destination, **arrays)
    return {name: list(value.shape) for name, value in arrays.items()}


def copy_input(source, destination, hashes):
    if not source.is_file():
        raise RuntimeError(f"missing frozen input: {source}")
    shutil.copy2(source, destination)
    source_hash = sha256(source)
    copied_hash = sha256(destination)
    if source_hash != copied_hash:
        raise RuntimeError(f"hash changed during copy: {source}")
    hashes[destination.name] = {"sha256": copied_hash, "source": str(source)}


def main():
    args = arguments()
    output = args.output.resolve()
    if output.exists():
        raise RuntimeError(f"refusing existing immutable input directory: {output}")
    source_root = args.source_root.resolve()
    final = source_root / "final"
    guides = source_root / "guides" / "registration.json"
    registration = json.loads(guides.read_text())
    if registration.get("size") != [627, 627]:
        raise RuntimeError("expected 627 px semantic-mesh-004 registration")

    scene = bpy.context.scene
    character = scene.objects.get("geometry_0")
    camera = scene.camera
    if not character or character.type != "MESH" or not camera or camera.data.type != "ORTHO":
        raise RuntimeError("frozen blend must contain geometry_0 and an orthographic scene camera")
    output.mkdir(parents=True)
    arrays = export_mesh(character, output / "baseline.npz")

    corners = [character.matrix_world @ Vector(corner) for corner in character.bound_box]
    center = sum(corners, Vector()) / len(corners)
    projections = {name: projection(camera, center, name) for name in VIEW_ORDER}
    for name in CARDINAL_VIEWS:
        expected = registration["views"][name]
        for field in ("u", "v", "toward_camera"):
            if not np.allclose(projections[name][field], expected[field], atol=2e-4):
                raise RuntimeError(f"{name}.{field} does not match frozen registration")
        projections[name]["registration_source"] = str(guides)
    camera_manifest = {
        "size": [627, 627],
        "pixel_convention": "Top-down PNG pixels. Integer coordinates identify pixel centres. Project p with dot(u[0:3], p)+u[3] and dot(v[0:3], p)+v[3].",
        "world_coordinate_system": "Blender world XYZ with Z up.",
        "views": projections,
    }
    (output / "cameras.json").write_text(json.dumps(camera_manifest, indent=2) + "\n")

    hashes = {}
    copy_input(final / "painted-atlas.png", output / "painted-atlas.png", hashes)
    for name in VIEW_ORDER:
        copy_input(final / f"painted-{name}.png", output / f"baseline-{name}.png", hashes)
    copy_input(args.original.resolve(), output / "original.png", hashes)
    copy_input(args.capeless.resolve(), output / "capeless.png", hashes)
    hashes["baseline.npz"] = {"sha256": sha256(output / "baseline.npz"), "source": "exported from packed frozen blend"}
    hashes["cameras.json"] = {"sha256": sha256(output / "cameras.json"), "source": "exported from frozen blend + guide registration"}
    receipt = {
        "source_blend": bpy.data.filepath,
        "source_blend_sha256": sha256(Path(bpy.data.filepath)),
        "geometry_object": character.name,
        "arrays": arrays,
        "camera_registration": str(guides),
        "files": hashes,
    }
    (output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")


if __name__ == "__main__":
    main()
