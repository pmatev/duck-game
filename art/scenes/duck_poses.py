"""Duck model sheet: a turnaround row and a row of expressive poses.

Usage: python duck_poses.py <output.png> [samples] [width] [sheet|test]
"""
import sys, os, math, bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import style
from duck_rig import build_duck

out = sys.argv[1] if len(sys.argv) > 1 else "duck_poses.png"
SAMPLES = int(sys.argv[2]) if len(sys.argv) > 2 else 32
WIDTH = int(sys.argv[3]) if len(sys.argv) > 3 else 1600
MODE = sys.argv[4] if len(sys.argv) > 4 else "sheet"
R = math.radians

style.reset()
mats = style.materials({
    "duck": "#F7CE4A", "beak": "#EE8A55", "eye": "#3B3734",
    "floor": "#F3E6D6", "spot": "#EADACB", "label": "#9C7F6E",
}, toon={"duck", "beak", "eye"}, highlight={"duck": 0.7, "beak": 0.5, "eye": 1.0})

# Backdrop: floor sweeping up into a wall (photo-studio cove)
bpy.ops.mesh.primitive_plane_add(size=1)
cove = bpy.context.object
bm_verts = []
W, D, H, RAD, STEPS = 30, 14, 12, 4.0, 24
import bmesh
bm = bmesh.new()
prof = [(-D, 0.0)]
for i in range(STEPS + 1):          # quarter circle from floor to wall
    a = R(90) * i / STEPS
    prof.append((10.0 - RAD + RAD * math.sin(a), RAD - RAD * math.cos(a)))
prof.append((10.0, H))
rows = []
for x in (-W / 2, W / 2):
    rows.append([bm.verts.new((x, y, z)) for y, z in prof])
for i in range(len(prof) - 1):
    bm.faces.new((rows[0][i], rows[1][i], rows[1][i + 1], rows[0][i + 1]))
bm.to_mesh(cove.data)
bm.free()
bpy.ops.object.shade_smooth()
cove.data.materials.append(mats["floor"])


def spot(x, y):
    """Soft circular floor spot under each duck, like a turntable mark."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=1.25, depth=0.02, location=(x, y, 0.01))
    bpy.context.object.data.materials.append(mats["spot"])


def label(text, x, y, elev):
    bpy.ops.object.text_add(location=(x, y, 0.03))
    t = bpy.context.object
    t.data.body = text
    t.data.align_x = "CENTER"
    t.data.size = 0.36
    t.rotation_euler = (R(90) - elev, 0, 0)
    t.data.materials.append(mats["label"])


if MODE == "test":
    build_duck("Duck0", mats, (0, 0, 0), {"turn": -35})
    cam_loc, target, ortho = (5.5, -6.5, 4.5), (0, 0, 1.0), 4.2
else:
    COLS = [-6.6, -2.2, 2.2, 6.6]
    turnaround = [
        ("FRONT", {"turn": -90}),
        ("THREE-QUARTER", {"turn": -40}),
        ("SIDE", {"turn": 0}),
        ("BACK", {"turn": 90}),
    ]
    poses = [
        ("CURIOUS", {"turn": -30, "head_pitch": -18, "head_roll": 18, "head_yaw": 10, "tail_lift": 10}),
        ("HAPPY", {"turn": -50, "squash": 0.82, "eyes": "happy", "wing_flap": 40, "tail_lift": 25,
                   "head_pitch": -12, "beak_open": 18}),
        ("SHY", {"turn": -15, "head_pitch": 18, "head_yaw": 38, "lean": 6, "wing_l": -8, "wing_r": -8,
                 "eyes": "closed", "tail_lift": -12}),
        ("SURPRISED", {"turn": -35, "squash": 1.2, "eyes": "wide", "wing_flap": 65, "head_lift": 0.12,
                       "head_pitch": -8, "tail_lift": 30, "beak_open": 28}),
    ]
    ROW_BACK, ROW_FRONT = 4.2, -3.4
    elev = R(34)
    for i, (txt, pose) in enumerate(turnaround):
        spot(COLS[i], ROW_BACK)
        build_duck(f"Turn{i}", mats, (COLS[i], ROW_BACK, 0), pose)
        label(txt, COLS[i], ROW_BACK - 1.75, elev)
    for i, (txt, pose) in enumerate(poses):
        spot(COLS[i], ROW_FRONT)
        build_duck(f"Pose{i}", mats, (COLS[i], ROW_FRONT, 0), pose)
        label(txt, COLS[i], ROW_FRONT - 1.75, elev)
    cam_loc = (0, -30 * math.cos(elev), 30 * math.sin(elev) + 1.0)
    target, ortho = (0, 0.6, 1.0), 17.0

bpy.ops.object.camera_add(location=cam_loc)
cam = bpy.context.object
bpy.context.scene.camera = cam
tgt = bpy.data.objects.new("Target", None)
tgt.location = target
bpy.context.scene.collection.objects.link(tgt)
cam.constraints.new("TRACK_TO").target = tgt
cam.data.type = "ORTHO"
cam.data.ortho_scale = ortho

style.lights()
style.render_settings(out, SAMPLES, WIDTH)
bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=out.rsplit(".", 1)[0] + ".blend")
print("RENDERED", out)
