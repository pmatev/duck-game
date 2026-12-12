"""Metaball rubber duck with independently posable parts.

Blender merges metaball objects that share a base name (the part before the dot),
so "Duck1" (body), "Duck1.001" (tail), ".002/.003" (wings) and ".004" (head) melt into one smooth
surface while each keeps its own transform. The beak and eyes are ordinary meshes
parented to the head, so they follow it.

    from duck_rig import build_duck
    duck = build_duck("Duck1", mats, location=(0, 0, 0), pose={...})

Pose keys (all optional, angles in degrees):
    turn          whole duck yaw
    lean          whole body pitch forward(+)/back(-)
    squash        body vertical scale (volume kept): <1 squashed, >1 stretched
    head_pitch    nod down(+)/look up(-)
    head_yaw      turn head left(+)/right(-)
    head_roll     tilt head sideways
    head_lift     raise the head (units)
    tail_lift     tail up(+)/down(-)
    wing_flap     wings out/up (both)
    wing_l, wing_r  per-wing override
    eyes          "open" | "happy" | "wide" | "closed"
    beak_open     degrees
"""
import math, bpy
from mathutils import Vector, Euler

R = math.radians
STIFF = 5.0   # higher = parts keep their shape, blend only where they meet


def _meta_obj(name, elements, parent, loc=(0, 0, 0), base=False, mat=None):
    mb = bpy.data.metaballs.new(name)
    mb.resolution = 0.08
    mb.render_resolution = 0.025
    mb.threshold = 0.6
    for e in elements:
        el = mb.elements.new(type=e.get("type", "ELLIPSOID"))
        el.co = e["co"]
        el.stiffness = e.get("stiffness", STIFF)
        # "r" = desired visible surface radius; convert to influence radius.
        # Surface sits where stiffness * (1 - d^2/R^2)^3 = threshold.
        if "r" in e:
            frac = math.sqrt(1 - (mb.threshold / el.stiffness) ** (1 / 3))
            el.radius = e["r"] / frac
        else:
            el.radius = e["radius"]
        sx, sy, sz = e.get("size", (1, 1, 1))
        el.size_x, el.size_y, el.size_z = sx, sy, sz
        if "rot" in e:
            el.rotation = Euler([R(a) for a in e["rot"]]).to_quaternion()
    if mat is not None:
        mb.materials.append(mat)
    ob = bpy.data.objects.new(name, mb)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    ob.location = loc
    return ob


def _mesh_sphere(name, loc, scale, mat, parent, seg=40):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2)
    ob = bpy.context.object
    ob.name = name
    ob.scale = scale
    sub = ob.modifiers.new("Smooth", "SUBSURF")
    sub.levels = sub.render_levels = 2
    bpy.ops.object.shade_smooth()
    ob.data.materials.append(mat)
    ob.parent = parent
    ob.location = loc
    return ob


def build_duck(name, mats, location=(0, 0, 0), pose=None, scale=1.0):
    p = pose or {}
    root = bpy.data.objects.new(name + "_root", None)
    bpy.context.scene.collection.objects.link(root)
    root.location = location
    root.rotation_euler = (0, 0, R(p.get("turn", 0)))
    root.scale = (scale,) * 3

    # Body pivot sits low so squash keeps the duck on the water/floor
    body_pivot = bpy.data.objects.new(name + "_bodypivot", None)
    bpy.context.scene.collection.objects.link(body_pivot)
    body_pivot.parent = root
    sq = p.get("squash", 1.0)
    side = 1 / math.sqrt(sq)
    body_pivot.scale = (side, side, sq)
    body_pivot.rotation_euler = (0, R(p.get("lean", 0)), 0)

    body = _meta_obj(name, [
        {"co": (0.0, 0, 0.6), "r": 1.05, "size": (1.0, 0.7, 0.57)},             # belly
        {"co": (0.42, 0, 0.82), "r": 0.68, "size": (1.0, 1.0, 0.9)},            # chest
    ], body_pivot, mat=mats["duck"])

    # Tail: pivots at the back of the body
    tail = _meta_obj(name + ".001", [
        {"co": (-0.22, 0, 0.18), "r": 0.5, "size": (0.9, 0.55, 0.55), "rot": (0, -40, 0)},
    ], body_pivot, loc=(-0.75, 0, 0.85))
    tail.rotation_euler = (0, R(-p.get("tail_lift", 0)), 0)

    # Wings: pivot at the shoulder, flap rotates outward/up
    flap = p.get("wing_flap", 0)
    for s, key in ((1, "wing_l"), (-1, "wing_r")):
        w = _meta_obj(name + (".002" if s > 0 else ".003"), [
            {"co": (-0.3, 0, -0.08), "r": 0.56, "size": (1.0, 0.26, 0.52),
             "rot": (0, 12, 0)},
        ], body_pivot, loc=(0.05, s * 0.7, 0.86))
        w.rotation_euler = (R(-s * p.get(key, flap)), 0, R(-s * p.get(key, flap) * 0.3))

    # Head: pivot at the neck so nods and turns look natural
    neck = bpy.data.objects.new(name + "_neck", None)
    bpy.context.scene.collection.objects.link(neck)
    neck.parent = body_pivot
    neck.location = (0.45, 0, 1.2 + p.get("head_lift", 0))
    neck.rotation_euler = Euler((R(p.get("head_roll", 0)), R(p.get("head_pitch", 0)), R(p.get("head_yaw", 0))), "ZYX")
    head = _meta_obj(name + ".004", [
        {"co": (0.1, 0, 0.5), "r": 0.6, "type": "BALL"},
        {"co": (0.0, 0, 0.0), "radius": 0.75, "stiffness": 1.2},              # soft neck fillet
    ], neck)

    # Beak: upper and lower halves so it can open
    beak_root = bpy.data.objects.new(name + "_beak", None)
    bpy.context.scene.collection.objects.link(beak_root)
    beak_root.parent = neck
    beak_root.location = (0.66, 0, 0.36)
    upper = _mesh_sphere(name + "_beakU", (0.17, 0, 0.03), (0.3, 0.24, 0.09), mats["beak"], beak_root)
    lower = _mesh_sphere(name + "_beakL", (0.13, 0, -0.04), (0.24, 0.19, 0.06), mats["beak"], beak_root)
    lower.rotation_euler = (0, R(p.get("beak_open", 0)), 0)
    upper.rotation_euler = (0, R(-p.get("beak_open", 0) * 0.4), 0)

    # Eyes
    eyes = p.get("eyes", "open")
    ez = {"open": 0.11, "happy": 0.035, "wide": 0.15, "closed": 0.015}[eyes]
    exy = 0.13 if eyes == "wide" else 0.085
    for s in (1, -1):
        e = _mesh_sphere(f"{name}_eye{s}", (0.58, s * 0.31, 0.64), (exy * 0.7, exy, ez), mats["eye"], neck, 24)
        e.rotation_euler = (R(s * -8), R(-12), R(s * 22))
        if eyes == "happy":      # upturned arcs: lift the middle with a tilt
            e.rotation_euler = (R(s * -8), R(8), R(s * 22))
    return root
