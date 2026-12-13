"""Rigs and animations for the NPCs (used by export_npcs.py).

How a character gets rigged:
  1. Before the sculpt fuses its parts, `snapshot()` keeps a copy of every rough form (each
     limb tube, sweep, blob...). Those forms still know what they are: a sleeve, a slipper, an ear.
  2. Each form is given the bones it may follow: by default the bones nearest to it, with a few
     per-character rules (Dad's gown follows his hips and spine, not his shins).
  3. Every vertex of the finished, fused mesh finds the form it came from and is weighted between
     that form's bones by distance, then the weights are smoothed so joins bend softly.
  4. Clips (idle, walk, notice...) are written as poses in plain character terms ("swing the left
     thigh 22 degrees forward") and keyed onto the bones, one NLA track per clip, so the glTF has
     one animation per clip with the same name.

Character axes (Blender): X is the character's left, -Y is where they face, Z is up. Bone names use
_L / _R for the character's own left and right. Bones are named with underscores because three.js
strips dots from node names.
"""
import math, bpy
from mathutils import Vector, Matrix, Euler, Quaternion
from mathutils.bvhtree import BVHTree

FPS = 30


# ---- 1. Keep the rough forms ------------------------------------------------------

class Form:
    def __init__(self, key, verts, tris):
        self.key = key
        self.verts = verts
        self.tris = tris
        self.bvh = BVHTree.FromPolygons(verts, tris)
        self.centre = sum(verts, Vector()) / len(verts)
        self.lo = Vector((min(v.x for v in verts), min(v.y for v in verts), min(v.z for v in verts)))
        self.hi = Vector((max(v.x for v in verts), max(v.y for v in verts), max(v.z for v in verts)))
        self.bones = None


def snapshot(S):
    """Copy every rough form of a sculpt (world space, modifiers applied) before it is fused."""
    dg = bpy.context.evaluated_depsgraph_get()
    forms = []
    objs = [(k, o) for k, os in S.regions.items() for o in os] + [(o.data.materials[0].name, o) for o in S.crisp]
    for key, o in objs:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        mw = o.matrix_world
        verts = [mw @ v.co for v in me.vertices]
        me.calc_loop_triangles()
        tris = [tuple(t.vertices) for t in me.loop_triangles]
        ev.to_mesh_clear()
        forms.append(Form(key, verts, tris))
    return forms


# ---- 2. Skeletons -------------------------------------------------------------------
# (name, head, tail, parent). Positions in metres, matching the sculpts in npc_sculpt.py.

def _mirror(bones):
    out = []
    for name, h, t, par in bones:
        if name.endswith("_L"):
            out.append((name, h, t, par))
            m = lambda p: (-p[0], p[1], p[2])
            out.append((name[:-2] + "_R", m(h), m(t), par[:-2] + "_R" if par and par.endswith("_L") else par))
        else:
            out.append((name, h, t, par))
    return out


def biped(hip_z, waist_z, chest_z, neck_z, head_z, top_z, shoulder, elbow, wrist, fingers, hip, knee, ankle, toe):
    """A person: hips > spine > chest > neck > head, arms off the chest, legs off the hips. Limb points are the left side."""
    return _mirror([
        ("root", (0, 0, 0), (0, 0.1 * top_z, 0), None),
        ("hips", (0, 0, hip_z), (0, 0, waist_z), "root"),
        ("spine", (0, 0, waist_z), (0, 0, chest_z), "hips"),
        ("chest", (0, 0, chest_z), (0, 0, neck_z), "spine"),
        ("neck", (0, 0, neck_z), (0, 0, head_z), "chest"),
        ("head", (0, 0, head_z), (0, 0, top_z), "neck"),
        ("upperarm_L", shoulder, elbow, "chest"),
        ("forearm_L", elbow, wrist, "upperarm_L"),
        ("hand_L", wrist, fingers, "forearm_L"),
        ("thigh_L", hip, knee, "hips"),
        ("shin_L", knee, ankle, "thigh_L"),
        ("foot_L", ankle, toe, "shin_L"),
    ])


SKELETONS = {
    "dad": biped(0.9, 1.08, 1.24, 1.4, 1.48, 1.82,
                 shoulder=(0.19, 0, 1.31), elbow=(0.295, -0.025, 1.05), wrist=(0.29, -0.105, 0.82), fingers=(0.285, -0.125, 0.7),
                 hip=(0.1, 0, 0.88), knee=(0.1, -0.01, 0.5), ankle=(0.1, 0, 0.1), toe=(0.105, -0.14, 0.035)),
    "pip": biped(0.44, 0.55, 0.66, 0.77, 0.83, 1.16,
                 shoulder=(0.11, 0, 0.75), elbow=(0.2, -0.015, 0.62), wrist=(0.23, -0.055, 0.48), fingers=(0.232, -0.065, 0.41),
                 hip=(0.08, 0, 0.44), knee=(0.077, -0.005, 0.27), ankle=(0.075, 0, 0.08), toe=(0.075, -0.095, 0.045)),
    "grandma": biped(0.46, 0.64, 0.82, 1.03, 1.1, 1.5,
                     shoulder=(0.19, 0, 1.0), elbow=(0.32, -0.025, 0.83), wrist=(0.35, -0.075, 0.7), fingers=(0.355, -0.095, 0.6),
                     hip=(0.1, 0, 0.42), knee=(0.1, -0.005, 0.24), ankle=(0.1, 0, 0.07), toe=(0.1, -0.13, 0.035)),
    "biscuit": _mirror([
        ("root", (0, 0, 0), (0, -0.06, 0), None),
        ("hips", (0, 0.32, 0.52), (0, 0.1, 0.5), "root"),
        ("spine", (0, 0.1, 0.5), (0, -0.14, 0.5), "hips"),
        ("chest", (0, -0.14, 0.5), (0, -0.32, 0.53), "spine"),
        ("neck", (0, -0.32, 0.53), (0, -0.41, 0.63), "chest"),
        ("head", (0, -0.41, 0.63), (0, -0.72, 0.64), "neck"),
        ("ear_L", (0.12, -0.44, 0.78), (0.168, -0.435, 0.56), "head"),
        ("tail1", (0, 0.36, 0.54), (0, 0.44, 0.63), "hips"),
        ("tail2", (0, 0.44, 0.63), (0, 0.51, 0.75), "tail1"),
        ("upperarm_L", (0.095, -0.2, 0.47), (0.095, -0.225, 0.27), "chest"),
        ("forearm_L", (0.095, -0.225, 0.27), (0.095, -0.235, 0.04), "upperarm_L"),
        ("hand_L", (0.095, -0.235, 0.04), (0.095, -0.3, 0.025), "forearm_L"),
        ("thigh_L", (0.1, 0.27, 0.49), (0.105, 0.2, 0.29), "hips"),
        ("shin_L", (0.105, 0.2, 0.29), (0.105, 0.29, 0.12), "thigh_L"),
        ("hock_L", (0.105, 0.29, 0.12), (0.105, 0.285, 0.04), "shin_L"),
        ("foot_L", (0.105, 0.285, 0.04), (0.105, 0.225, 0.025), "hock_L"),
    ]),
    "duchess": _mirror([
        ("root", (0, 0, 0), (0, -0.03, 0), None),
        ("hips", (0, 0.08, 0.06), (0, 0.0, 0.2), "root"),
        ("spine", (0, 0.0, 0.2), (0, -0.04, 0.31), "hips"),
        ("neck", (0, -0.04, 0.31), (0, -0.05, 0.39), "spine"),
        ("head", (0, -0.05, 0.39), (0, -0.065, 0.5), "neck"),
        ("ear_L", (0.045, -0.055, 0.46), (0.06, -0.055, 0.535), "head"),
        ("upperarm_L", (0.04, -0.045, 0.27), (0.045, -0.085, 0.15), "spine"),
        ("forearm_L", (0.045, -0.085, 0.15), (0.045, -0.1, 0.03), "upperarm_L"),
        ("hand_L", (0.045, -0.1, 0.03), (0.045, -0.15, 0.016), "forearm_L"),
        ("tail1", (0, 0.12, 0.05), (0.04, 0.2, 0.04), "hips"),
        ("tail2", (0.04, 0.2, 0.04), (0.08, 0.24, 0.12), "tail1"),
        ("tail3", (0.08, 0.24, 0.12), (0.075, 0.24, 0.27), "tail2"),
        ("tail4", (0.075, 0.24, 0.27), (0.02, 0.205, 0.395), "tail3"),
        ("tail5", (0.02, 0.205, 0.395), (-0.035, 0.17, 0.4), "tail4"),
    ]),
    "bubbles": [
        ("root", (0, 0, 0), (0, 0, 0.05), None),
        ("body", (0, -0.03, 0.12), (0, 0.015, 0.12), "root"),
        ("tail", (0, 0.015, 0.12), (0, 0.07, 0.12), "body"),
        ("fin_L", (0.016, -0.005, 0.112), (0.024, 0.008, 0.108), "body"),
        ("fin_R", (-0.016, -0.005, 0.112), (-0.024, 0.008, 0.108), "body"),
    ],
}


# ---- 3. Which bones each rough form may follow ---------------------------------------

def side(c):
    return "L" if c.x > 0 else "R"


def rules_dad(f):
    c, s = f.centre, side(f.centre)
    if f.key in ("ink", "inkBrow", "hairDad") or (f.key == "skin" and f.lo.z > 1.42):
        return ["head"]
    if f.key == "skin" and f.hi.z > 1.4:
        return ["neck", "head"]
    if f.key == "gown" and f.hi.z - f.lo.z > 1.0:
        return ["hips", "spine", "chest", "neck"]   # the gown body follows the trunk; the legs step out under the hem
    if f.key == "gown" and abs(c.x) < 0.14:
        return ["spine", "chest", "neck"]                                 # shawl collar
    if f.key == "gown":
        return ["chest", f"upperarm_{s}", f"forearm_{s}"]                 # sleeve
    if f.key == "gownBelt":
        return ["hips", "spine"]
    if f.key == "skin" and c.z > 0.6:
        return [f"forearm_{s}", f"hand_{s}"]
    if f.key in ("skin", "slipper"):
        return [f"shin_{s}", f"foot_{s}"]
    return None


def rules_pip(f):
    c, s = f.centre, side(f.centre)
    if f.key in ("ink", "inkBrow", "hairPip") or (f.key == "skin" and f.lo.z > 0.8):
        return ["head"]
    if f.key == "skin" and abs(c.x) < 0.06:
        return ["neck", "head"]
    if f.key == "skin":
        return [f"upperarm_{s}", f"forearm_{s}", f"hand_{s}"]
    if f.key == "pipShirt" and abs(c.x) < 0.05:
        return ["hips", "spine", "chest"]
    if f.key == "pipShirt":
        return ["chest", f"upperarm_{s}"]
    if f.key == "denim" and f.hi.z - f.lo.z < 0.3 and f.lo.z > 0.3 and abs(c.x) < 0.05:
        return ["hips", "spine"]                     # seat and bib
    if f.key in ("denim", "gownBelt", "bell") and c.z > 0.55:
        return ["spine", "chest"]                    # straps, pocket, buttons
    if f.key == "denim":
        return ["hips", f"thigh_{s}", f"shin_{s}"]
    if f.key == "welly":
        return [f"shin_{s}", f"foot_{s}"]
    return None


def rules_grandma(f):
    c, s = f.centre, side(f.centre)
    if f.key in ("ink", "inkBrow", "hairGran", "eye") or (f.key == "skinGran" and f.lo.z > 1.08):
        return ["head"]
    if f.key == "skinGran" and abs(c.x) < 0.05 and c.z > 1.0:
        return ["neck", "head"]
    if f.key == "teal":
        return ["hand_R"]                             # the watering can
    if f.key == "cardigan" and abs(c.x) < 0.05:
        return ["hips", "spine", "chest", "neck"]
    if f.key == "cardigan":
        return ["chest", f"upperarm_{s}", f"forearm_{s}"]
    if f.key == "skinGran" and c.z > 0.5:
        return [f"forearm_{s}", f"hand_{s}"]
    if f.key in ("apron", "cream"):
        return ["hips", "spine", "chest"]
    if f.key in ("skinGran", "mat"):
        return [f"shin_{s}", f"foot_{s}"]
    return None


def rules_biscuit(f):
    c, s = f.centre, side(f.centre)
    if f.key in ("ink", "eye"):
        return ["head"]
    if f.key == "dogCoat" and f.hi.z > 0.75 and abs(c.x) > 0.08:
        return [f"ear_{s}"]
    if f.key == "dogCoat" and c.y < -0.4 and abs(c.x) < 0.05:
        return ["head"]
    if f.key == "cream" and c.y < -0.5:
        return ["head"]                               # muzzle
    if f.key in ("cream", "bell", "teal") and abs(c.x) < 0.05:
        return ["chest", "neck"]                      # bib, collar, tag
    if f.key == "cream" and c.y < 0:
        return [f"forearm_{s}", f"hand_{s}"]
    if f.key == "cream":
        return [f"hock_{s}", f"foot_{s}"]
    return None                                       # coat: nearest bones


def rules_duchess(f):
    c, s = f.centre, side(f.centre)
    if f.key in ("ink", "mat") and c.z > 0.38 and f.hi.z < 0.45:
        return ["head"]                               # lids, nose
    if f.key in ("catCoat", "mat") and f.lo.z > 0.44 and abs(c.x) > 0.03:
        return [f"ear_{s}"]
    if f.key == "catCoat" and f.lo.z > 0.33 and abs(c.x) < 0.03 and f.hi.z - f.lo.z < 0.2:
        return ["head"]
    if f.key == "catBib" and c.z > 0.37:
        return ["head"]                               # muzzle
    if f.key in ("collarRed", "bell"):
        return ["neck", "spine"]
    if f.key == "catBib" and abs(c.x) < 0.02:
        return ["spine", "neck"]                      # bib
    if f.key == "catBib" and c.y < -0.07:
        return [f"forearm_{s}", f"hand_{s}"]
    if f.key == "catBib":
        return ["hips"]                               # tucked hind toes
    return None


def rules_bubbles(f):
    c = f.centre
    if f.key == "fin" and c.y > 0.02:
        return ["tail"]
    if f.key == "fin" and abs(c.x) > 0.012:
        return ["fin_L" if c.x > 0 else "fin_R"]
    return ["body"]


RULES = {"dad": rules_dad, "pip": rules_pip, "grandma": rules_grandma, "biscuit": rules_biscuit,
         "duchess": rules_duchess, "bubbles": rules_bubbles}
# How quickly weights fall off between bones (metres): bigger is softer
SOFT = {"dad": 0.03, "pip": 0.022, "grandma": 0.028, "biscuit": 0.025, "duchess": 0.014, "bubbles": 0.006}
# Bones that never deform (the root only carries the character around)
NO_DEFORM = {"root"}


def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (a + ab * t - p).length


# ---- 4. Build the armature and skin the mesh -----------------------------------------

def build_armature(name):
    bones = SKELETONS[name]
    data = bpy.data.armatures.new(f"{name}_rig")
    arm = bpy.data.objects.new(f"{name}_rig", data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = {}
    for bname, h, t, par in bones:
        b = data.edit_bones.new(bname)
        b.head, b.tail = Vector(h), Vector(t)
        b.align_roll(Vector((0, -1, 0)) if abs((b.tail - b.head).normalized().y) < 0.9 else Vector((0, 0, 1)))
        b.use_deform = bname not in NO_DEFORM
        eb[bname] = b
    for bname, h, t, par in bones:
        if par:
            eb[bname].parent = eb[par]
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def skin(name, obj, arm, forms):
    """Weight every vertex of the finished mesh between the bones of the rough form it came from."""
    bones = {bn: (Vector(h), Vector(t)) for bn, h, t, par in SKELETONS[name] if bn not in NO_DEFORM}
    rule = RULES[name]
    for f in forms:
        f.bones = rule(f)
        if f.bones is None:
            # Nearest bones: every vertex votes for its closest bone; keep bones with a fair share
            votes = {}
            for v in f.verts:
                bn = min(bones, key=lambda k: seg_dist(v, *bones[k]))
                votes[bn] = votes.get(bn, 0) + 1
            f.bones = [bn for bn, n in votes.items() if n >= 0.04 * len(f.verts)]
    groups = {bn: obj.vertex_groups.new(name=bn) for bn in bones}
    mat_of_vert = {}
    me = obj.data
    for p in me.polygons:
        key = me.materials[p.material_index].name
        for vi in p.vertices:
            mat_of_vert[vi] = key
    by_key = {}
    for f in forms:
        by_key.setdefault(f.key, []).append(f)
    sigma = SOFT[name]
    for v in me.vertices:
        p = obj.matrix_world @ v.co
        cands = by_key.get(mat_of_vert.get(v.index), forms)
        # The form this vertex came from: the nearest rough surface of the same material
        best, bd = None, 1e9
        for f in cands:
            hit = f.bvh.find_nearest(p)
            if hit[0] is not None and hit[3] < bd:
                best, bd = f, hit[3]
        ds = {bn: seg_dist(p, *bones[bn]) for bn in best.bones}
        dmin = min(ds.values())
        w = {bn: math.exp(-(d - dmin) / sigma) for bn, d in ds.items()}
        w = dict(sorted(w.items(), key=lambda kv: -kv[1])[:4])
        tot = sum(w.values())
        for bn, x in w.items():
            if x / tot > 0.01:
                groups[bn].add([v.index], x / tot, "REPLACE")
    # Soften the seams between forms, then keep at most four bones per vertex
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=2)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.parent = arm
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm


# ---- 5. Clips -------------------------------------------------------------------------
# A clip is a function of time t (seconds) returning a pose: {bone: (x, y, z) degrees about the
# character's own axes, applied X then Y then Z}, plus optional "root_z" (metres) bob.
# Rotations about X: +x tips an upward bone forward (a nod) and a downward bone backward.
# So for legs and arms, swinging forward is -x.

TAU = 2 * math.pi


def wave(t, period, phase=0.0):
    return math.sin(TAU * (t / period + phase))


def ease(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def env(t, up, hold, down):
    """0 -> 1 by `up`, held until `hold`, back to 0 by `down` (seconds), eased."""
    if t < up:
        return ease(t / up)
    if t < hold:
        return 1.0
    return 1.0 - ease((t - hold) / (down - hold))


def person_idle(k):
    """A slow, relaxed breathing loop with a little weight shift and a glance. k scales the energy (Pip fidgets more)."""
    L = 4.0

    def pose(t):
        br = wave(t, L / 2)                    # two breaths per loop
        sway = wave(t, L)
        return {
            "hips": (0, 0, 2 * k * sway), "spine": (1.2 * br, 1.5 * k * sway, 0), "chest": (-1.5 * br, -1.5 * k * sway, 0),
            "neck": (1 * br, 0, 0), "head": (2 * k * wave(t, L, 0.25), 3 * k * sway, 6 * k * wave(t, L, 0.1)),
            "upperarm_L": (-2 * br, 0, 0), "upperarm_R": (-2 * br, 0, 0),
            "forearm_L": (-6 - 3 * br, 0, 0), "forearm_R": (-6 - 3 * br, 0, 0),
            "root_z": 0.004 * k * br,
        }
    return L, True, pose


def person_walk(period, thigh, knee, arm, bob, k=1.0):
    """A plain walk cycle in place (the game moves the character). One loop is one left step and one right step."""

    def pose(t):
        p = {"root_z": -bob * math.cos(2 * TAU * t / period) * 0.5 - bob * 0.5}
        for s, ph in (("L", 0.0), ("R", 0.5)):
            sw = wave(t, period, ph)                 # +1: this leg fully forward
            lift = max(0.0, math.cos(TAU * (t / period + ph)))  # swinging forward through the air
            p[f"thigh_{s}"] = (-thigh * sw - 6 * lift, 0, 0)
            p[f"shin_{s}"] = (knee * lift + 4, 0, 0)
            p[f"foot_{s}"] = (thigh * sw * 0.35 - knee * lift * 0.5 + 6 * lift - 2, 0, 0)
            p[f"upperarm_{s}"] = (arm * sw, 0, 0)        # arms swing against the legs (L arm with R leg)
            p[f"forearm_{s}"] = (-10 - 0.5 * arm * max(0.0, sw) - 4, 0, 0)
        tw = wave(t, period)
        p["hips"] = (0, 0, 5 * k * tw)
        p["spine"] = (3, 0, -3 * k * tw)
        p["chest"] = (0, 2 * k * math.cos(TAU * t / period), -3 * k * tw)
        p["head"] = (-2, 0, 1 * k * tw)
        # arms are the opposite of the same-side leg: flip L/R
        p["upperarm_L"], p["upperarm_R"] = (arm * wave(t, period, 0.5), 0, 0), (arm * wave(t, period), 0, 0)
        return p
    return period, True, pose


def person_notice(k=1.0):
    """Spots something (the duck): a small startle up, then leans in and stares, then relaxes. Not looped."""
    L = 2.0

    def pose(t):
        jump = env(t, 0.12, 0.2, 0.45)           # a quick lift of the shoulders
        lean = env(t, 0.35, 1.4, 2.0)            # leaning in to look
        return {
            "root_z": 0.01 * k * jump - 0.01 * lean,
            "spine": (6 * lean, 0, 0), "chest": (4 * lean - 4 * jump, 0, 0),
            "neck": (2 * lean, 0, 0), "head": (2 * lean - 8 * jump, 0, 0),
            "upperarm_L": (-10 * lean, 0, 8 * jump), "upperarm_R": (-10 * lean, 0, -8 * jump),
            "forearm_L": (-25 * lean - 15 * jump, 0, 0), "forearm_R": (-25 * lean - 15 * jump, 0, 0),
            "thigh_L": (-6 * lean, 0, 0), "thigh_R": (-6 * lean, 0, 0),
            "shin_L": (12 * lean, 0, 0), "shin_R": (12 * lean, 0, 0), "foot_L": (-6 * lean, 0, 0), "foot_R": (-6 * lean, 0, 0),
        }
    return L, False, pose


def dog_idle():
    L = 3.0

    def pose(t):
        br = wave(t, L / 3)
        wag = wave(t, L / 9)                     # a happy, quick wag
        return {
            "chest": (0, 0, 0), "spine": (1.0 * br, 0, 0),
            "neck": (-3 * wave(t, L, 0.2), 0, 0), "head": (0, 10 * max(0.0, wave(t, L, 0.6)) ** 2, 4 * wave(t, L)),
            "tail1": (0, 0, 22 * wag), "tail2": (0, 0, 18 * wave(t, L / 9, 0.12)),
            "ear_L": (0, -6 * max(0.0, wave(t, L, 0.1)) ** 4, 0), "ear_R": (0, 3 * br, 0),
            "root_z": 0.002 * br,
        }
    return L, True, pose


def dog_walk(period=0.6, swing=22.0):
    """A trot: diagonal legs move together (front-left with hind-right)."""

    def pose(t):
        p = {"root_z": -0.008 * (1 + math.cos(2 * TAU * t / period)) * 0.5}
        for s, ph_f, ph_h in (("L", 0.0, 0.5), ("R", 0.5, 0.0)):
            f, fl = wave(t, period, ph_f), max(0.0, math.cos(TAU * (t / period + ph_f)))
            h, hl = wave(t, period, ph_h), max(0.0, math.cos(TAU * (t / period + ph_h)))
            p[f"upperarm_{s}"] = (-swing * f, 0, 0)
            p[f"forearm_{s}"] = (35 * fl, 0, 0)                  # foreleg folds back when lifted
            p[f"hand_{s}"] = (30 * fl, 0, 0)
            p[f"thigh_{s}"] = (-swing * h - 8 * hl, 0, 0)
            p[f"shin_{s}"] = (26 * hl, 0, 0)                     # hock folds up and back
            p[f"hock_{s}"] = (-18 * hl, 0, 0)
            p[f"foot_{s}"] = (-14 * hl, 0, 0)
        p["spine"] = (0, 0, 3 * wave(t, period))
        p["chest"] = (0, 0, -3 * wave(t, period))
        p["head"] = (2 * math.cos(2 * TAU * t / period), 0, 0)
        p["tail1"] = (0, 0, 15 * wave(t, period / 2))
        p["tail2"] = (0, 0, 12 * wave(t, period / 2, 0.15))
        p["ear_L"] = (0, 6 * math.cos(2 * TAU * t / period), 0)
        p["ear_R"] = (0, -6 * math.cos(2 * TAU * t / period), 0)
        return p
    return period, True, pose


def dog_notice():
    L = 1.6

    def pose(t):
        a = env(t, 0.2, 1.1, 1.6)
        return {"neck": (-14 * a, 0, 0), "head": (6 * a, 0, 0), "chest": (-4 * a, 0, 0),
                "ear_L": (0, -18 * a, 0), "ear_R": (0, 18 * a, 0),
                "tail1": (-25 * a, 0, 0), "tail2": (-10 * a, 0, 0), "root_z": 0.006 * a}
    return L, False, pose


def cat_idle():
    L = 6.0

    def pose(t):
        br = wave(t, L / 4)
        flick = max(0.0, wave(t, L, 0.3)) ** 12      # an ear twitch once a loop
        return {
            "spine": (1.5 * br, 0, 0), "neck": (-1 * br, 0, 0),
            "head": (2 * wave(t, L, 0.5), 0, 8 * wave(t, L)),
            "ear_L": (0, -12 * flick, 0),
            "tail3": (0, 6 * wave(t, L / 2), 0), "tail4": (0, 0, 10 * wave(t, L / 2, 0.1)), "tail5": (0, 0, 18 * wave(t, L / 2, 0.2)),
        }
    return L, True, pose


def cat_notice():
    L = 1.6

    def pose(t):
        a = env(t, 0.18, 1.1, 1.6)
        return {"spine": (-5 * a, 0, 0), "neck": (-6 * a, 0, 0), "head": (4 * a, 0, 0),
                "ear_L": (-10 * a, 0, -8 * a), "ear_R": (-10 * a, 0, 8 * a),
                "tail4": (0, 0, 12 * wave(t, 0.4) * a), "tail5": (0, 0, 22 * wave(t, 0.4, 0.15) * a)}
    return L, False, pose


def fish_swim():
    L = 2.0

    def pose(t):
        return {"body": (0, 0, 6 * wave(t, L / 2)), "tail": (0, 0, -26 * wave(t, L / 2, 0.15)),
                "fin_L": (0, 0, 25 * wave(t, L / 4)), "fin_R": (0, 0, -25 * wave(t, L / 4)),
                "root_z": 0.004 * wave(t, L)}
    return L, True, pose


CLIPS = {
    "dad": {"idle": person_idle(1.0), "walk": person_walk(1.15, thigh=22, knee=40, arm=16, bob=0.02), "notice": person_notice(1.0)},
    "pip": {"idle": person_idle(1.6), "walk": person_walk(0.8, thigh=26, knee=45, arm=24, bob=0.018, k=1.4), "notice": person_notice(1.5)},
    "grandma": {"idle": person_idle(0.8), "walk": person_walk(1.2, thigh=21, knee=36, arm=8, bob=0.012, k=1.4), "notice": person_notice(0.7)},
    "biscuit": {"idle": dog_idle(), "walk": dog_walk(), "notice": dog_notice()},
    "duchess": {"idle": cat_idle(), "notice": cat_notice()},
    "bubbles": {"swim": fish_swim()},
}


def _local_rot(arm, bname, deg):
    """A rotation given about the character's axes, turned into the bone's own rest frame."""
    R = Euler([math.radians(a) for a in deg], "XYZ").to_quaternion()
    M = arm.data.bones[bname].matrix_local.to_quaternion()
    return M.inverted() @ R @ M


def animate(name, arm):
    """Key every clip onto the armature, one NLA track per clip. Returns {clip: (seconds, looped)}."""
    ad = arm.animation_data_create()
    info = {}
    for clip, (length, loop, pose) in CLIPS.get(name, {}).items():
        act = bpy.data.actions.new(clip)
        ad.action = act
        frames = round(length * FPS)
        for pb in arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
        for fr in range(0, frames + 1, 2 if frames > 40 else 1):
            t = (fr % frames) / FPS if loop else fr / FPS
            p = pose(t)
            for pb in arm.pose.bones:
                q = _local_rot(arm, pb.name, p[pb.name]) if pb.name in p else Quaternion()
                pb.rotation_quaternion = q
                pb.keyframe_insert("rotation_quaternion", frame=fr)
            root = arm.pose.bones["root"]
            z = p.get("root_z", 0.0)
            # root bone points along -Y, so its local axes differ: set an armature-space offset
            M = arm.data.bones["root"].matrix_local.to_3x3()
            root.location = M.inverted() @ Vector((0, 0, z))
            root.keyframe_insert("location", frame=fr)
        ad.action = None
        track = ad.nla_tracks.new()
        track.name = clip
        track.strips.new(clip, 0, act)
        info[clip] = (length, loop)
    return info


def walk_speed(name, arm, clip="walk"):
    """How fast the walk moves the planted foot backwards (metres per second): the speed the game should
    move the character at so its feet do not slide. Measured from the posed skeleton."""
    if clip not in CLIPS.get(name, {}):
        return None
    length, loop, pose = CLIPS[name][clip]
    foot = "foot_L" if "foot_L" in arm.data.bones else None
    if not foot:
        return None
    ad = arm.animation_data
    act = bpy.data.actions[clip]
    track = ad.nla_tracks[clip]
    track.is_solo = True
    ad.action = act
    frames = round(length * FPS)
    pts = []
    for fr in range(frames + 1):
        bpy.context.scene.frame_set(fr)
        bpy.context.view_layer.update()
        pb = arm.pose.bones[foot]
        pts.append((arm.matrix_world @ pb.head))
    ad.action = None
    track.is_solo = False
    # Planted frames: the lowest third of the foot's height
    zs = sorted(p.z for p in pts)
    lo = zs[len(zs) // 3]
    speeds = [(pts[i].y - pts[i + 1].y) * -FPS for i in range(frames) if pts[i].z <= lo and pts[i + 1].z <= lo]
    return sum(speeds) / len(speeds) if speeds else None
