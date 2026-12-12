"""Export the metaball duck as a game-ready, skinned glTF for the browser game.

Usage (from the art/ folder):
    python scenes/export_duck.py ../public/models/duck.glb [resolution] [target_tris]

What it does:
  1. Builds the duck in its rest pose with duck_rig.build_duck().
  2. Converts the metaball family into one mesh and decimates it to a game budget.
  3. Builds an armature whose bones sit on the rig's pivots:
        root > body > tail, wing_L, wing_R, neck > beak_U, beak_L, eye_L, eye_R
     Every bone points along +Y with zero roll, so in glTF each joint's rest rotation
     is identity and the game can apply the pose keys as plain parent-space rotations.
  4. Skins the body mesh from the metaball field itself: each vertex is weighted by how
     much each part's elements contribute to the surface there, so the soft joins bend
     the same way the metaballs melt together.
  5. Joins beak and eyes in as rigid parts, and exports one skinned mesh with three
     materials named duck, beak and eye (the game swaps in its cel shader by name).
"""
import sys, os, math, bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, Matrix
import style
import duck_rig
from duck_rig import build_duck

OUT = sys.argv[1] if len(sys.argv) > 1 else "duck.glb"
RES = float(sys.argv[2]) if len(sys.argv) > 2 else 0.045
TARGET_TRIS = int(sys.argv[3]) if len(sys.argv) > 3 else 6000
SHARPEN = 2.0   # >1 makes joins bend more like the separate parts

PALETTE = {"duck": "#F7CE4A", "beak": "#EE8A55", "eye": "#3B3734"}

style.reset()
mats = {}
for k, hexcode in PALETTE.items():
    m = bpy.data.materials.new(k)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*style.srgb_to_linear(hexcode), 1)
    bsdf.inputs["Roughness"].default_value = 0.4
    mats[k] = m

root = build_duck("Duck", mats)
bpy.context.view_layer.update()

obj = {o.name: o for o in bpy.data.objects}

# ---- 1. Pivots (world space, rest pose) -------------------------------------------
PIVOTS = {
    "root": obj["Duck_root"],
    "body": obj["Duck_bodypivot"],
    "tail": obj["Duck.001"],
    "wing_L": obj["Duck.002"],
    "wing_R": obj["Duck.003"],
    "neck": obj["Duck_neck"],
    "beak_U": obj["Duck_beakU"],
    "beak_L": obj["Duck_beakL"],
    "eye_L": obj["Duck_eye1"],
    "eye_R": obj["Duck_eye-1"],
}
PARENT = {"root": None, "body": "root", "tail": "body", "wing_L": "body", "wing_R": "body",
          "neck": "body", "beak_U": "neck", "beak_L": "neck", "eye_L": "neck", "eye_R": "neck"}
# Beak halves hinge at the beak root, not at their own centres
beak_root_pos = obj["Duck_beak"].matrix_world.translation.copy()
pivot_pos = {k: o.matrix_world.translation.copy() for k, o in PIVOTS.items()}
pivot_pos["beak_U"] = beak_root_pos
pivot_pos["beak_L"] = beak_root_pos

# ---- 2. Metaball field per part (for skin weights) --------------------------------
META_PART = {"Duck": "body", "Duck.001": "tail", "Duck.002": "wing_L", "Duck.003": "wing_R",
             "Duck.004": "neck"}
elements = []   # (part, world matrix inverse incl. element frame, R, stiffness, size)
for oname, part in META_PART.items():
    o = obj[oname]
    mb = o.data
    for el in mb.elements:
        m = o.matrix_world @ Matrix.Translation(el.co) @ el.rotation.to_matrix().to_4x4()
        size = Vector((el.size_x, el.size_y, el.size_z)) if el.type == "ELLIPSOID" else Vector((1, 1, 1))
        elements.append((part, m.inverted(), el.radius, el.stiffness, size))
threshold = obj["Duck"].data.threshold


def part_fields(p):
    f = {}
    for part, inv, R, stiff, size in elements:
        q = inv @ p
        q = Vector((q.x / size.x, q.y / size.y, q.z / size.z))
        d2 = q.length_squared / (R * R)
        if d2 < 1.0:
            f[part] = f.get(part, 0.0) + stiff * (1 - d2) ** 3
    return f


# ---- 3. Metaballs -> one decimated mesh --------------------------------------------
for o in (obj[n] for n in META_PART):
    o.data.resolution = RES
bpy.context.view_layer.update()
bpy.ops.object.select_all(action="DESELECT")
base = obj["Duck"]
base.select_set(True)
bpy.context.view_layer.objects.active = base
bpy.ops.object.convert(target="MESH")
body = bpy.context.view_layer.objects.active
# Converted mesh keeps the base object's transform; bake it so vertices are world space
mw = body.matrix_world.copy()
body.parent = None
body.data.transform(mw)
body.matrix_world = Matrix.Identity(4)
body.name = "DuckBody"
for o in [obj[n] for n in META_PART if n != "Duck" and n in bpy.data.objects]:
    bpy.data.objects.remove(o, do_unlink=True)
tris_before = sum(len(p.vertices) - 2 for p in body.data.polygons)
if tris_before > TARGET_TRIS:
    dec = body.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = TARGET_TRIS / tris_before
    bpy.ops.object.modifier_apply(modifier=dec.name)
bpy.ops.object.shade_smooth()
if not body.data.materials:
    body.data.materials.append(mats["duck"])

# ---- 4. Rigid parts: apply subsurf, bake to world space ---------------------------
rigid = {}
for bone, oname in (("beak_U", "Duck_beakU"), ("beak_L", "Duck_beakL"),
                    ("eye_L", "Duck_eye1"), ("eye_R", "Duck_eye-1")):
    o = obj[oname]
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    for mod in list(o.modifiers):      # base UV spheres are dense enough at game scale
        o.modifiers.remove(mod)
    mw = o.matrix_world.copy()
    o.parent = None
    o.data.transform(mw)
    o.matrix_world = Matrix.Identity(4)
    rigid[bone] = o

# ---- 5. Armature ------------------------------------------------------------------
arm_data = bpy.data.armatures.new("DuckRig")
arm = bpy.data.objects.new("DuckRig", arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.ops.object.select_all(action="DESELECT")
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
eb = {}
for name in PIVOTS:
    b = arm_data.edit_bones.new(name)
    b.head = pivot_pos[name]
    b.tail = pivot_pos[name] + Vector((0, 0.15, 0))   # +Y, roll 0 -> identity rest frame
    b.roll = 0.0
    b.use_deform = name != "root"
    eb[name] = b
for name, par in PARENT.items():
    if par:
        eb[name].parent = eb[par]
        eb[name].use_connect = False
bpy.ops.object.mode_set(mode="OBJECT")

# ---- 6. Skin weights --------------------------------------------------------------
for name in PIVOTS:
    if name != "root":
        body.vertex_groups.new(name=name)
vg = {g.name: g for g in body.vertex_groups}
for v in body.data.vertices:
    f = part_fields(v.co)
    if not f:
        # Vertex slightly outside every field after decimation: nearest pivot wins
        part = min(META_PART.values(), key=lambda k: (pivot_pos[k] - v.co).length)
        f = {part: 1.0}
    w = {k: x ** SHARPEN for k, x in f.items()}
    tot = sum(w.values())
    for k, x in w.items():
        if x / tot > 0.01:
            vg[k].add([v.index], x / tot, "REPLACE")

for bone, o in rigid.items():
    g = o.vertex_groups.new(name=bone)
    g.add([v.index for v in o.data.vertices], 1.0, "REPLACE")

# Join rigid parts into the body so the game gets one skinned mesh
bpy.ops.object.select_all(action="DESELECT")
for o in rigid.values():
    o.select_set(True)
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active

body.parent = arm
mod = body.modifiers.new("Armature", "ARMATURE")
mod.object = arm

# Remove helper empties
for n in ("Duck_root", "Duck_bodypivot", "Duck_neck", "Duck_beak"):
    if n in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[n], do_unlink=True)

tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
print(f"metaball mesh {tris_before} tris -> final {tris} tris, {len(body.data.vertices)} verts")

# ---- 7. Export --------------------------------------------------------------------
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_yup=True,
    export_skins=True,
    export_animations=False,
    export_apply=False,
    export_normals=True,
    export_texcoords=False,
    export_materials="EXPORT",
)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "renders", "duck_game_rig.blend"))
print("EXPORTED", OUT)
