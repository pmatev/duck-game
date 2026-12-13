"""The six NPCs, exported as static glTF models for the game.

Usage (from the art/ folder):
    python scenes/export_npcs.py ../public/models/npcs [name ...]

Each character is sculpted in scenes/npc_sculpt.py (fused, smoothed forms with clean
single shapes for heads and clothes), at real-world size in metres, facing -Y (towards
the camera), standing on z = 0, then rigged and animated by scenes/npc_rig.py: one skinned mesh
on an armature, with one glTF animation per clip (idle, walk, notice... see npc_rig.CLIPS).
The armature's extras carry `walkSpeed` (metres per second at which the walk's feet stay planted).

Materials are named after palette keys; the game swaps in its cel shader by name, so the
colours below must match PALETTE in src/style.ts (they are only used for Blender previews).
The look sheets are in the "Duck game: NPC visual design" doc.
"""
import sys, os, bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import style
import npc_sculpt
import npc_rig

OUT_DIR = sys.argv[1] if len(sys.argv) > 1 else "npcs"
ONLY = set(sys.argv[2:])

PALETTE = {
    "eye": "#3B3734", "mat": "#EBA1A0", "ink": "#3B3734", "inkBrow": "#3E2A22",
    "skin": "#B97A57", "skinGran": "#C48A66",
    "hairPip": "#5A3A2E", "hairDad": "#3E2A22", "hairGran": "#D8D8E2",
    "pipShirt": "#A893D9", "denim": "#5E8CCB", "welly": "#D95B5B",
    "gown": "#3F5A8A", "gownBelt": "#8FB3E0", "slipper": "#9A9AA6",
    "cardigan": "#8E5E94", "apron": "#74A865", "teal": "#4F9C9A",
    "dogCoat": "#D9A066", "cream": "#F3E3C8",
    "catCoat": "#8C93A8", "catBib": "#F4F1EC", "collarRed": "#D9534F", "bell": "#E0B44C",
    "fish": "#F2954A", "fin": "#F7C08A",
}

MATS = {}


def mat(key):
    if key not in MATS:
        m = bpy.data.materials.new(key)
        m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*style.srgb_to_linear(PALETTE[key]), 1)
        MATS[key] = m
    return MATS[key]


os.makedirs(OUT_DIR, exist_ok=True)
for name, build in npc_sculpt.SCULPTED.items():
    if ONLY and name not in ONLY:
        continue
    style.reset()
    MATS.clear()
    S = npc_sculpt.Sculpt(name, mat)
    build(S)
    forms = npc_rig.snapshot(S)
    obj = S.finish()
    arm = npc_rig.build_armature(name)
    npc_rig.skin(name, obj, arm, forms)
    clips = npc_rig.animate(name, arm)
    speed = npc_rig.walk_speed(name, arm)
    if speed:
        arm["walkSpeed"] = round(speed, 4)
    bpy.context.scene.frame_set(0)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    arm.select_set(True)
    out = os.path.join(OUT_DIR, f"{name}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", use_selection=True, export_yup=True,
        export_apply=True, export_normals=True, export_texcoords=False, export_materials="EXPORT",
        export_skins=True, export_animations=True, export_animation_mode="NLA_TRACKS", export_extras=True,
        export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
    )
    print(f"{name}: {len(obj.data.polygons)} faces, height {max(v.co.z for v in obj.data.vertices):.2f} m, "
          f"clips {sorted(clips)}, walk {speed and round(speed, 3)} m/s -> {out}")
