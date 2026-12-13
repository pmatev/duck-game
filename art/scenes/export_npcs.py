"""First-pass blockouts of the six NPCs, exported as static glTF models for the game.

Usage (from the art/ folder):
    python scenes/export_npcs.py ../public/models/npcs [name ...]

Each character is built from soft primitives (spheres, capsules, rounded boxes) in the
toy-like style of the duck, at real-world size in metres, facing -Y (towards the camera),
standing on z = 0. No rigs yet: this pass is for judging shapes, colours and scale.

Materials are named after palette keys; the game swaps in its cel shader by name, so the
colours below must match PALETTE in src/style.ts (they are only used for Blender previews).
The look sheets are in the "Duck game: NPC visual design" doc.
"""
import sys, os, math, bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector
import style
import npc_sculpt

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


class Builder:
    """Collects the parts of one character, then joins them into a single mesh."""

    def __init__(self, name):
        self.name = name
        self.parts = []

    def _add(self, obj, key, subdiv=0):
        obj.data.materials.clear()
        obj.data.materials.append(mat(key))
        for p in obj.data.polygons:
            p.use_smooth = True
        if subdiv:
            obj.modifiers.new("sub", "SUBSURF").levels = subdiv
        self.parts.append(obj)
        return obj

    def ell(self, c, r, key, rot=(0, 0, 0), seg=32):
        """Ellipsoid at c with radii r (x, y, z), optional Euler rotation in degrees."""
        bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=1, location=c)
        o = bpy.context.object
        o.scale = r
        o.rotation_euler = [math.radians(a) for a in rot]
        return self._add(o, key)

    def ball(self, c, r, key):
        return self.ell(c, (r, r, r), key)

    def cap(self, a, b, r, key, r2=None):
        """Capsule (or tapered capsule) from point a to point b."""
        a, b = Vector(a), Vector(b)
        r2 = r if r2 is None else r2
        d = b - a
        bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=r, radius2=r2, depth=d.length, location=(a + b) / 2)
        o = bpy.context.object
        o.rotation_mode = "QUATERNION"
        o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
        self._add(o, key)
        self.ball(a, r, key)
        self.ball(b, r2, key)
        return o

    def cone(self, c, r1, r2, h, key, rot=(0, 0, 0), bevel=0.0):
        """Truncated cone standing on c (base centre), softened with a bevel."""
        bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=r1, radius2=r2, depth=h, location=(c[0], c[1], c[2] + h / 2))
        o = bpy.context.object
        o.rotation_euler = [math.radians(a) for a in rot]
        if bevel:
            m = o.modifiers.new("bevel", "BEVEL")
            m.width = bevel
            m.segments = 4
            m.limit_method = "ANGLE"
        return self._add(o, key)

    def rbox(self, c, half, radius, key, rot=(0, 0, 0)):
        bpy.ops.mesh.primitive_cube_add(size=2, location=c)
        o = bpy.context.object
        o.scale = half
        o.rotation_euler = [math.radians(a) for a in rot]
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        m = o.modifiers.new("bevel", "BEVEL")
        m.width = radius
        m.segments = 5
        return self._add(o, key)

    def torus(self, c, major, minor, key, rot=(0, 0, 0)):
        bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=12, major_radius=major, minor_radius=minor, location=c)
        o = bpy.context.object
        o.rotation_euler = [math.radians(a) for a in rot]
        return self._add(o, key)

    def on_sphere(self, centre, radius, x, z):
        """Point on the front (-Y) of a sphere at the given x and z."""
        cx, cy, cz = centre
        dx, dz = x - cx, z - cz
        return (x, cy - math.sqrt(max(radius ** 2 - dx * dx - dz * dz, 0)), z)

    def face(self, head, r, eye_z, eye_dx, mouth=True, eye_h=0.032, eye_w=0.022, nose="skin"):
        """Dot eyes, a small nose and a smile on the front of a spherical head."""
        for s in (-1, 1):
            p = self.on_sphere(head, r, head[0] + s * eye_dx, eye_z)
            self.ell(p, (eye_w, 0.012, eye_h), "eye")
        if nose:
            self.ball(self.on_sphere(head, r, head[0], eye_z - 0.035), 0.026, nose)
        if mouth:
            p = self.on_sphere(head, r, head[0], eye_z - 0.085)
            self.ell(p, (0.03, 0.01, 0.009), "eye")

    def glasses(self, head, r, eye_z, eye_dx, ring, key="eye"):
        for s in (-1, 1):
            p = Vector(self.on_sphere(head, r, head[0] + s * eye_dx, eye_z)) + Vector((0, -0.012, 0))
            self.torus(p, ring, 0.007, key, rot=(90, 0, 0))
        mid = Vector(self.on_sphere(head, r, head[0], eye_z + 0.01)) + Vector((0, -0.02, 0))
        self.cap(mid + Vector((-eye_dx + ring, 0, 0)), mid + Vector((eye_dx - ring, 0, 0)), 0.006, key)

    def finish(self):
        for o in self.parts:
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            for m in list(o.modifiers):
                bpy.ops.object.modifier_apply(modifier=m.name)
        bpy.ops.object.select_all(action="DESELECT")
        for o in self.parts:
            o.select_set(True)
        bpy.context.view_layer.objects.active = self.parts[0]
        bpy.ops.object.join()
        obj = bpy.context.object
        obj.name = self.name
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        return obj


# ---- The family ----------------------------------------------------------------------

def pip(B):
    """Pip, about 6: 1.15 m, 3 heads tall, hair tuft, dungarees, big red wellies."""
    for s in (-1, 1):
        x = s * 0.075
        B.rbox((x, -0.015, 0.09), (0.06, 0.085, 0.09), 0.045, "welly")      # wellies
        B.cap((x, 0, 0.16), (x, 0, 0.42), 0.058, "denim")                     # legs
        B.cap((s * 0.16, 0, 0.72), (s * 0.2, -0.02, 0.6), 0.052, "pipShirt")  # short sleeves
        B.cap((s * 0.2, -0.02, 0.6), (s * 0.23, -0.06, 0.47), 0.045, "skin")  # forearms
        B.ell((s * 0.235, -0.07, 0.44), (0.05, 0.045, 0.055), "skin")          # mitten hands
        B.cap((s * 0.06, -0.1, 0.7), (s * 0.12, -0.02, 0.79), 0.02, "denim")  # straps
    B.ell((0, 0, 0.6), (0.16, 0.125, 0.2), "pipShirt")                        # T-shirt
    B.ell((0, 0, 0.47), (0.17, 0.135, 0.13), "denim")                         # dungaree seat
    B.rbox((0, -0.1, 0.56), (0.1, 0.04, 0.1), 0.035, "denim")                  # bib
    B.rbox((0, -0.135, 0.55), (0.055, 0.012, 0.045), 0.01, "gownBelt")         # bib pocket
    head, r = (0, 0, 0.93), 0.19
    B.ball(head, r, "skin")
    B.ell((0, 0.035, 0.99), (0.2, 0.19, 0.16), "hairPip")                      # hair cap
    B.ell((0.07, 0.0, 1.13), (0.06, 0.05, 0.08), "hairPip", rot=(0, -30, 0))   # tuft
    B.ell((0.13, -0.01, 1.1), (0.05, 0.045, 0.07), "hairPip", rot=(0, -55, 0))
    B.ell((-0.02, 0.02, 1.13), (0.045, 0.04, 0.06), "hairPip", rot=(0, 20, 0))
    for s in (-1, 1):
        B.ell((s * 0.185, 0, 0.92), (0.035, 0.03, 0.045), "skin")              # ears
    B.face(head, r, 0.94, 0.07)


def dad(B):
    """Dad: 1.8 m, 4 heads, long navy dressing gown, bed-head hair, round glasses."""
    for s in (-1, 1):
        x = s * 0.1
        B.ell((x, -0.04, 0.04), (0.07, 0.12, 0.045), "slipper")                # slippers
        B.cap((x, 0, 0.06), (x, 0, 0.2), 0.045, "skin")                         # ankles
        B.cap((s * 0.25, 0, 1.3), (s * 0.31, -0.03, 1.0), 0.075, "gown")        # upper arms
        B.cap((s * 0.31, -0.03, 1.0), (s * 0.3, -0.08, 0.8), 0.07, "gown", r2=0.075)  # sleeves
        B.ell((s * 0.3, -0.09, 0.74), (0.06, 0.055, 0.075), "skin")             # hands
    B.cone((0, 0, 0.14), 0.27, 0.22, 1.0, "gown", bevel=0.06)                   # gown skirt
    B.ell((0, 0, 1.18), (0.25, 0.17, 0.2), "gown")                               # chest
    B.ell((0, 0, 1.3), (0.28, 0.16, 0.1), "gown")                                # shoulders
    B.torus((0, 0, 0.88), 0.235, 0.025, "gownBelt")                              # belt
    B.ell((0.1, -0.24, 0.84), (0.03, 0.02, 0.1), "gownBelt")                     # belt ends
    B.ell((0.06, -0.24, 0.82), (0.03, 0.02, 0.09), "gownBelt", rot=(0, 25, 0))
    B.cap((0, 0, 1.32), (0, 0, 1.42), 0.075, "skin")                             # neck
    head, r = (0, 0, 1.57), 0.19
    B.ell(head, (r, r, r * 1.08), "skin")
    B.ell((0, 0.04, 1.65), (0.2, 0.19, 0.14), "hairDad")                         # bed-head
    for x, z, rx, ang in ((-0.1, 1.76, 0.06, 35), (0.02, 1.79, 0.065, -10), (0.12, 1.75, 0.055, -40), (0.06, 1.68, 0.05, -70)):
        B.ell((x, 0.03, z), (rx, 0.05, 0.035), "hairDad", rot=(0, ang, 0))
    for s in (-1, 1):
        B.ell((s * 0.19, 0, 1.56), (0.035, 0.03, 0.05), "skin")
    B.face(head, r, 1.58, 0.072)
    B.glasses(head, r, 1.58, 0.072, 0.045)


def grandma(B):
    """Grandma Rosa: 1.55 m, short and round, silver bun, plum cardigan, green apron, watering can."""
    for s in (-1, 1):
        x = s * 0.1
        B.ell((x, -0.05, 0.045), (0.07, 0.11, 0.05), "mat")                      # pink slippers
        B.cap((x, 0, 0.06), (x, 0, 0.26), 0.05, "skinGran")                      # legs
        B.cap((s * 0.3, 0, 0.98), (s * 0.35, -0.05, 0.72), 0.07, "cardigan")     # arms
        B.ell((s * 0.35, -0.08, 0.66), (0.06, 0.055, 0.065), "skinGran")         # hands
    B.ell((0, 0, 0.66), (0.31, 0.25, 0.44), "cardigan")                          # round body
    B.ell((0, -0.13, 0.58), (0.24, 0.13, 0.32), "apron")                         # apron
    B.rbox((0, -0.245, 0.5), (0.08, 0.01, 0.06), 0.01, "apron")                   # apron pocket
    for z in (0.8, 0.92):
        B.ball(B.on_sphere((0, 0, 0.66), 0.27, 0, z), 0.018, "cream")           # cardigan buttons
    head, r = (0, 0, 1.22), 0.18
    B.ball(head, r, "skinGran")
    B.ell((0, 0.04, 1.28), (0.19, 0.18, 0.13), "hairGran")                       # hair
    B.ell((0, 0.05, 1.45), (0.1, 0.1, 0.1), "hairGran")                          # bun
    for s in (-1, 1):
        B.ell((s * 0.175, 0, 1.21), (0.033, 0.028, 0.045), "skinGran")
    B.face(head, r, 1.22, 0.07, nose="skinGran")
    B.glasses(head, r, 1.22, 0.07, 0.055)
    # Watering can in her right hand (her right is -X when she faces -Y)
    can = Vector((-0.42, -0.12, 0.5))
    B.cone(tuple(can), 0.1, 0.085, 0.18, "teal", bevel=0.02)
    B.cap(can + Vector((0.03, 0, 0.12)), can + Vector((0.07, -0.25, 0.27)), 0.018, "teal", r2=0.012)
    B.torus(can + Vector((0.0, 0, 0.2)), 0.07, 0.014, "teal", rot=(90, 0, 90))
    B.ell(can + Vector((0.075, -0.265, 0.28)), (0.03, 0.02, 0.03), "teal", rot=(30, 0, 0))


# ---- The pets ------------------------------------------------------------------------

def biscuit(B):
    """Biscuit: a big soft loaf of a dog, 60 cm at the shoulder, floppy ears, cream muzzle."""
    for x in (-0.11, 0.11):
        for y in (-0.22, 0.24):
            B.cap((x, y, 0.06), (x, y, 0.3), 0.065, "dogCoat")                  # legs
            B.ell((x, y - 0.03, 0.04), (0.07, 0.085, 0.045), "cream")           # paws
    B.ell((0, 0.02, 0.44), (0.21, 0.4, 0.2), "dogCoat")                          # body
    B.ell((0, -0.2, 0.38), (0.15, 0.2, 0.13), "cream")                           # chest
    B.cap((0, 0.38, 0.5), (0, 0.55, 0.68), 0.05, "dogCoat", r2=0.035)            # tail
    B.cap((0, -0.3, 0.52), (0, -0.4, 0.6), 0.13, "dogCoat")                      # neck
    B.torus((0, -0.33, 0.55), 0.12, 0.022, "teal", rot=(70, 0, 0))               # collar
    B.ell((0, -0.44, 0.46), (0.03, 0.01, 0.035), "bell")                          # bone tag
    head, r = (0, -0.45, 0.66), 0.16
    B.ball(head, r, "dogCoat")
    B.ell((0, -0.58, 0.6), (0.095, 0.11, 0.075), "cream")                        # muzzle
    B.ell((0, -0.685, 0.63), (0.035, 0.025, 0.028), "eye")                        # nose
    B.ell((0, -0.67, 0.565), (0.03, 0.01, 0.008), "eye")                          # mouth
    for s in (-1, 1):
        B.ell((s * 0.16, -0.43, 0.6), (0.035, 0.08, 0.14), "dogCoat", rot=(0, s * 12, 0))  # ears
        p = B.on_sphere(head, r, s * 0.065, 0.71)
        B.ell(p, (0.022, 0.012, 0.03), "eye")


def duchess(B):
    """Duchess: a slim, upright, sitting cat, 45 cm to the ear tips, tail straight up, bell collar."""
    B.ell((0, 0.03, 0.13), (0.12, 0.15, 0.13), "catCoat")                        # haunches
    B.ell((0, -0.04, 0.25), (0.09, 0.09, 0.14), "catCoat")                       # chest
    B.ell((0, -0.09, 0.24), (0.06, 0.05, 0.11), "catBib")                        # white bib
    for s in (-1, 1):
        B.cap((s * 0.045, -0.1, 0.03), (s * 0.045, -0.08, 0.2), 0.025, "catCoat") # front legs
        B.ell((s * 0.045, -0.12, 0.02), (0.03, 0.045, 0.022), "catBib")           # paws
        B.ell((s * 0.11, 0.0, 0.03), (0.04, 0.07, 0.025), "catBib")               # back paws
    B.cap((0, 0.16, 0.06), (0, 0.19, 0.44), 0.022, "catCoat", r2=0.02)           # tail, straight up
    B.cap((0, 0.19, 0.44), (-0.04, 0.17, 0.5), 0.02, "catCoat")                  # curl at the tip
    B.torus((0, -0.06, 0.355), 0.05, 0.01, "collarRed", rot=(75, 0, 0))          # collar
    B.ball((0, -0.115, 0.33), 0.016, "bell")                                     # bell
    head, r = (0, -0.06, 0.42), 0.075
    B.ell(head, (0.085, r, r), "catCoat")
    B.ell((0, -0.12, 0.4), (0.04, 0.025, 0.025), "catBib")                      # muzzle
    B.ball((0, -0.142, 0.41), 0.009, "mat")                                      # pink nose
    for s in (-1, 1):
        B.cone((s * 0.045, -0.05, 0.465), 0.03, 0.002, 0.06, "catCoat", rot=(0, s * -15, 0))  # ears
        p = B.on_sphere((0, -0.06, 0.42), 0.075, s * 0.03, 0.435)
        B.ell(p, (0.016, 0.008, 0.006), "eye")                                  # half-closed lids


def bubbles(B):
    """Bubbles: a round goldfish, 6 cm long, with a huge flowing tail, floating at 12 cm."""
    z = 0.12
    B.ell((0, 0, z), (0.018, 0.03, 0.024), "fish")                               # body, facing -Y
    B.ell((0, 0.04, z + 0.008), (0.004, 0.026, 0.02), "fin", rot=(-20, 0, 0))    # tail, upper lobe
    B.ell((0, 0.04, z - 0.01), (0.004, 0.024, 0.016), "fin", rot=(25, 0, 0))     # tail, lower lobe
    B.ell((0, 0.0, z + 0.025), (0.003, 0.016, 0.01), "fin", rot=(15, 0, 0))      # dorsal fin
    for s in (-1, 1):
        B.ell((s * 0.018, -0.005, z - 0.008), (0.003, 0.01, 0.006), "fin", rot=(0, 0, s * 25))
        B.ell((s * 0.012, -0.02, z + 0.006), (0.004, 0.003, 0.005), "eye")


CAST = {"pip": pip, "dad": dad, "grandma": grandma, "biscuit": biscuit, "duchess": duchess, "bubbles": bubbles}

os.makedirs(OUT_DIR, exist_ok=True)
for name, build in CAST.items():
    if ONLY and name not in ONLY:
        continue
    style.reset()
    MATS.clear()
    if name in npc_sculpt.SCULPTED:
        # Sculpt-style: organic, continuous surfaces (art/scenes/npc_sculpt.py)
        S = npc_sculpt.Sculpt(name, mat)
        npc_sculpt.SCULPTED[name](S)
        obj = S.finish()
    else:
        B = Builder(name)
        build(B)
        obj = B.finish()
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    out = os.path.join(OUT_DIR, f"{name}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", use_selection=True, export_yup=True,
        export_apply=True, export_normals=True, export_texcoords=False, export_materials="EXPORT",
    )
    print(f"{name}: {len(obj.data.polygons)} faces, height {max(v.co.z for v in obj.data.vertices):.2f} m -> {out}")
