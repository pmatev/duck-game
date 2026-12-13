"""Sculpt-style character building for the NPCs: organic, continuous surfaces instead of
separate primitives snapped together.

How a character is made:
  - Rough forms come from three tools: skin-modifier skeletons (a chain of points with a
    radius at each, like a wire armature padded with clay), lathed profiles (a side outline
    spun round, for gowns and skirts), and soft ellipsoids.
  - The forms of one material (all the skin, all of the gown...) are fused into ONE surface
    with a voxel remesh, then smoothed, so joins become soft fillets instead of seams.
  - Small details that must stay crisp (eyes, moustache) are added as they are.
Each fused region keeps its own material, so the game's cel shader still swaps in by name.
"""
import math, bpy
from mathutils import Vector


class Sculpt:
    def __init__(self, name, mat):
        self.name = name
        self.mat = mat          # function: palette key -> material
        self.regions = {}       # palette key -> [objects to fuse]
        self.crisp = []         # objects added as they are

    # ---- rough forms --------------------------------------------------------------

    def _take(self, o, key, fuse):
        o.data.materials.clear()
        o.data.materials.append(self.mat(key))
        (self.regions.setdefault(key, []) if fuse else self.crisp).append(o)
        return o

    def limb(self, key, points, radii, fuse=True):
        """A padded chain through `points` (metres), with a radius at each point."""
        me = bpy.data.meshes.new("limb")
        me.from_pydata([tuple(p) for p in points], [(i, i + 1) for i in range(len(points) - 1)], [])
        o = bpy.data.objects.new("limb", me)
        bpy.context.collection.objects.link(o)
        o.modifiers.new("skin", "SKIN")
        for v, r in zip(me.skin_vertices[0].data, radii):
            v.radius = (r, r)
        me.skin_vertices[0].data[0].use_root = True
        o.modifiers.new("sub", "SUBSURF").levels = 2
        return self._take(o, key, fuse)

    def blob(self, key, c, r, rot=(0, 0, 0), fuse=True, seg=32):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=1, location=c)
        o = bpy.context.object
        o.scale = r
        o.rotation_euler = [math.radians(a) for a in rot]
        return self._take(o, key, fuse)

    def lathe(self, key, profile, c=(0, 0, 0), squash_y=1.0, fuse=True, subdiv=0):
        """Spin a side outline [(radius, z), ...] round the vertical axis; squash_y flattens front to back."""
        segs = 48
        verts, faces = [], []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            for r, z in profile:
                verts.append((c[0] + r * math.cos(a), c[1] + r * math.sin(a) * squash_y, c[2] + z))
        n = len(profile)
        for i in range(segs):
            j = (i + 1) % segs
            for k in range(n - 1):
                faces.append((i * n + k, j * n + k, j * n + k + 1, i * n + k + 1))
        me = bpy.data.meshes.new("lathe")
        me.from_pydata(verts, [], faces)
        o = bpy.data.objects.new("lathe", me)
        bpy.context.collection.objects.link(o)
        if subdiv:
            o.modifiers.new("sub", "SUBSURF").levels = subdiv
        return self._take(o, key, fuse)

    def ring(self, key, c, major, minor, rot=(0, 0, 0), squash_y=1.0, fuse=True):
        bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=12, major_radius=major, minor_radius=minor, location=c)
        o = bpy.context.object
        o.rotation_euler = [math.radians(a) for a in rot]
        o.scale = (1, squash_y, 1)
        return self._take(o, key, fuse)

    # ---- fusing -------------------------------------------------------------------

    def _apply_all(self, o):
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=m.name)

    def _join(self, objs):
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            self._apply_all(o)
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if len(objs) > 1:
            bpy.ops.object.join()
        return bpy.context.object

    def fuse(self, key, voxel=0.004, smooth=40, keep=0.06):
        """Fuse a region into one surface, then decimate it to a game budget while keeping the
        smooth normals of the dense surface (transferred as custom normals), so the cel
        shader's hard light/shadow edge runs cleanly instead of wobbling over facets."""
        o = self._join(self.regions[key])
        rm = o.modifiers.new("remesh", "REMESH")
        rm.mode = "VOXEL"
        rm.voxel_size = voxel
        sm = o.modifiers.new("smooth", "LAPLACIANSMOOTH")
        sm.iterations = smooth
        sm.lambda_factor = 1.0
        sm.use_volume_preserve = True
        self._apply_all(o)
        for p in o.data.polygons:
            p.use_smooth = True
        dense = o.copy()
        dense.data = o.data.copy()
        bpy.context.collection.objects.link(dense)
        dec = o.modifiers.new("decimate", "DECIMATE")
        dec.ratio = keep
        dt = o.modifiers.new("normals", "DATA_TRANSFER")
        dt.object = dense
        dt.use_loop_data = True
        dt.data_types_loops = {"CUSTOM_NORMAL"}
        dt.loop_mapping = "POLYINTERP_NEAREST"
        self._apply_all(o)
        bpy.data.objects.remove(dense)
        o.data.materials.clear()
        o.data.materials.append(self.mat(key))
        for p in o.data.polygons:
            p.use_smooth = True
        return o

    def finish(self, settings=None):
        """Fuse every region (optional per-key settings), add the crisp parts, join into one object."""
        settings = settings or {}
        parts = [self.fuse(k, **settings.get(k, {})) for k in list(self.regions)]
        for o in self.crisp:
            for p in o.data.polygons:
                p.use_smooth = True
        parts += self.crisp
        obj = self._join(parts)
        obj.name = self.name
        return obj


def on_front(c, r, x, z):
    """Point on the front (-Y) of an ellipsoid centred at c with radii r, at the given x and z."""
    dx, dz = (x - c[0]) / r[0], (z - c[2]) / r[2]
    return Vector((x, c[1] - r[1] * math.sqrt(max(1 - dx * dx - dz * dz, 0)), z))


def dad(S):
    """Dad, 1.8 m: tall, long flared dressing gown with a shawl collar, bed-head hair, a big moustache."""
    # Gown: a lathed outline, flaring to the hem and nipped at the belt, flattened front to back
    S.lathe("gown", [(0.0, 0.13), (0.29, 0.13), (0.3, 0.16), (0.27, 0.45), (0.235, 0.8), (0.215, 0.9),
                     (0.235, 1.05), (0.25, 1.2), (0.235, 1.3), (0.17, 1.37), (0.09, 1.41), (0.0, 1.42)], squash_y=0.72,
            fuse=False, subdiv=2)  # kept as one clean lathed surface; only the sleeves are fused
    # Shawl collar: a rolled band from behind the neck down to the belt, on each side
    for s in (-1, 1):
        # Shawl collar: a separate smooth roll lying on the gown, so its edge reads crisply
        S.limb("gown", [(s * 0.075, 0.06, 1.43), (s * 0.12, -0.06, 1.4), (s * 0.1, -0.15, 1.27), (s * 0.06, -0.175, 1.12), (s * 0.02, -0.18, 0.96)],
               [0.03, 0.038, 0.036, 0.032, 0.026], fuse=False)
        # Sleeves: shoulder, elbow (slightly bent forward), wide cuff
        S.limb("gown", [(s * 0.2, 0, 1.3), (s * 0.29, 0.0, 1.12), (s * 0.3, -0.05, 0.95), (s * 0.29, -0.1, 0.84), (s * 0.29, -0.105, 0.8)], [0.075, 0.068, 0.07, 0.08, 0.085])
    # Belt and its hanging knot
    S.ring("gownBelt", (0, 0, 0.9), 0.22, 0.022, squash_y=0.74)
    S.limb("gownBelt", [(0.07, -0.17, 0.9), (0.1, -0.19, 0.8), (0.11, -0.19, 0.72)], [0.022, 0.02, 0.018])
    S.limb("gownBelt", [(0.07, -0.17, 0.9), (0.04, -0.19, 0.81), (0.04, -0.19, 0.74)], [0.022, 0.02, 0.018])
    S.blob("gownBelt", (0.07, -0.17, 0.9), (0.035, 0.025, 0.03))

    # Skin: head with a softly squared jaw, nose and ears, the V of the chest, hands, ankles
    head_c, head_r = (0, -0.01, 1.62), (0.175, 0.17, 0.2)
    S.blob("skin", head_c, head_r, fuse=False, seg=64)                         # one clean shape: no lumps on the face
    S.limb("skin", [(0, 0.0, 1.36), (0, -0.01, 1.5)], [0.07, 0.072], fuse=False)  # neck, hidden under the jaw
    nose = on_front(head_c, head_r, 0, 1.595)
    S.limb("skin", [nose + Vector((0, 0.02, 0.03)), nose + Vector((0, -0.015, -0.005))], [0.018, 0.026], fuse=False)
    for s in (-1, 1):
        S.blob("skin", (s * 0.17, 0.0, 1.61), (0.03, 0.04, 0.05), rot=(0, 0, s * 20), fuse=False)  # ears
        # Mitten hand: palm and a thumb, coming out of the cuff
        S.limb("skin", [(s * 0.29, -0.105, 0.84), (s * 0.29, -0.11, 0.77), (s * 0.285, -0.12, 0.71)], [0.04, 0.05, 0.042])
        S.limb("skin", [(s * 0.28, -0.12, 0.78), (s * 0.262, -0.15, 0.75)], [0.02, 0.018])
        S.limb("skin", [(s * 0.1, 0.0, 0.07), (s * 0.1, 0.0, 0.16)], [0.04, 0.042])  # ankles
        S.limb("slipper", [(s * 0.1, 0.06, 0.04), (s * 0.1, -0.05, 0.04), (s * 0.105, -0.13, 0.035)], [0.05, 0.06, 0.05])

    # Bed-head hair: a cap plus tufts sticking out at angles, fused into one soft mass
    S.blob("hairDad", (0, 0.02, 1.69), (0.185, 0.18, 0.14))
    for x, y, z, dx, dy, dz in ((-0.12, -0.02, 1.76, -0.08, -0.02, 0.06), (-0.04, -0.05, 1.8, -0.02, -0.07, 0.06),
                                 (0.06, -0.03, 1.8, 0.04, -0.06, 0.07), (0.13, 0.0, 1.75, 0.09, 0.0, 0.05),
                                 (0.02, 0.08, 1.79, 0.0, 0.07, 0.06), (-0.1, 0.08, 1.75, -0.05, 0.08, 0.03)):
        S.limb("hairDad", [(x, y, z), (x + 0.6 * dx, y + 0.6 * dy, z + 0.6 * dz)], [0.06, 0.022])

    # Crisp details: eyes, brows, mouth
    for s in (-1, 1):
        e = on_front(head_c, head_r, s * 0.068, 1.63)
        # Modelled features use the "ink" keys so the game can hide them and draw the face instead (?face=drawn)
        S.blob("ink", e, (0.02, 0.012, 0.03), fuse=False)
        S.limb("inkBrow", [e + Vector((-s * 0.03, -0.012, 0.055)), e + Vector((s * 0.03, -0.012, 0.06))], [0.009, 0.007], fuse=False)
    # Moustache: a full, soft, slightly droopy bar under the nose, in his hair colour (stays modelled in both face styles)
    for s in (-1, 1):
        pts = [on_front(head_c, head_r, x, z) + Vector((0, -dy, 0)) for x, z, dy in
               ((s * 0.004, 1.568, 0.012), (s * 0.03, 1.564, 0.011), (s * 0.055, 1.552, 0.008), (s * 0.068, 1.536, 0.005))]
        S.limb("hairDad", pts, [0.024, 0.023, 0.018, 0.009], fuse=False)
    m = on_front(head_c, head_r, 0, 1.535)
    S.limb("ink", [m + Vector((-0.03, 0.006, 0.006)), m + Vector((0, -0.002, -0.002)), m + Vector((0.03, 0.006, 0.006))], [0.007, 0.008, 0.007], fuse=False)


SCULPTED = {"dad": dad}
