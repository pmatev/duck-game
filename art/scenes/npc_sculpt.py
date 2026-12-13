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
import math, bpy, bmesh
from mathutils import Vector


class Sculpt:
    def __init__(self, name, mat):
        self.name = name
        self.mat = mat          # function: palette key -> material
        self.regions = {}       # palette key -> [objects to fuse]
        self.crisp = []         # objects added as they are
        self.voxel = 0.004      # remesh detail; smaller characters use a finer one
        self.smooth = 40        # smoothing after the remesh; less keeps swept shapes' flat sides firmer

    # ---- rough forms --------------------------------------------------------------

    def _take(self, o, key, fuse):
        o.data.materials.clear()
        o.data.materials.append(self.mat(key))
        (self.regions.setdefault(key, []) if fuse else self.crisp).append(o)
        return o

    def limb(self, key, points, radii, fuse=True, squash=None):
        """A padded chain through `points` (metres), with a radius at each point. `squash` (sx, sy, sz)
        flattens it about its middle, e.g. for ears."""
        pivot = sum((Vector(p) for p in points), Vector()) / len(points) if squash else Vector()
        me = bpy.data.meshes.new("limb")
        me.from_pydata([tuple(Vector(p) - pivot) for p in points], [(i, i + 1) for i in range(len(points) - 1)], [])
        o = bpy.data.objects.new("limb", me)
        o.location = pivot
        if squash:
            o.scale = squash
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

    def loft(self, key, stations, fuse=True, segs=32):
        """A smooth tube along Y through elliptical cross-sections [(y, z, half_width, half_height), ...]
        (for animal bodies: one continuous torso instead of overlapping balls). Ends are capped."""
        verts, faces = [], []
        for y, z, w, h in stations:
            for i in range(segs):
                a = 2 * math.pi * i / segs
                verts.append((w * math.cos(a), y, z + h * math.sin(a)))
        n = len(stations)
        for k in range(n - 1):
            for i in range(segs):
                j = (i + 1) % segs
                faces.append((k * segs + i, k * segs + j, (k + 1) * segs + j, (k + 1) * segs + i))
        for k, rev in ((0, True), (n - 1, False)):
            ring = [k * segs + i for i in range(segs)]
            faces.append(tuple(reversed(ring)) if rev else tuple(ring))
        me = bpy.data.meshes.new("loft")
        me.from_pydata(verts, [], faces)
        o = bpy.data.objects.new("loft", me)
        bpy.context.collection.objects.link(o)
        o.modifiers.new("sub", "SUBSURF").levels = 2
        return self._take(o, key, fuse)

    def sweep(self, key, path, w, h, n=2.5, off=None, fuse=True, segs=28, steps=6, subdiv=1):
        """Sweep a shaped cross-section along a curved spine: the main tool for bodies and limbs.

        path: spine points (metres), smoothed with a Catmull-Rom curve.
        w:    half-width at each point, measured sideways (along X; characters are symmetric).
        h:    half-depth at each point, across the spine in the other direction (front-back for a
              vertical leg, up-down for a horizontal body).
        n:    cross-section shape: 2 is an ellipse, 3-4 a rounded square (flat sides, firm edges).
        off:  shifts each section's centre along the depth direction (e.g. a deep chest hangs low).
        Ends are closed with a fan, so give the end sections small sizes for a soft tip."""
        P = [Vector(p) for p in path]
        k = len(P)
        off = off or [0.0] * k

        def at(seg, t):
            p0, p1, p2, p3 = P[max(seg - 1, 0)], P[seg], P[min(seg + 1, k - 1)], P[min(seg + 2, k - 1)]
            t2, t3 = t * t, t * t * t
            return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)

        samples = []  # (position, w, h, off)
        for seg in range(k - 1):
            for i in range(steps):
                t = i / steps
                lerp = lambda a: a[seg] + (a[seg + 1] - a[seg]) * t
                samples.append((at(seg, t), lerp(w), lerp(h), lerp(off)))
        samples.append((P[-1], w[-1], h[-1], off[-1]))
        # Frames: "w" starts out sideways (X), falling back to front-back for paths that run sideways,
        # then is carried along the curve without twisting (parallel transport).
        tangents = []
        for i in range(len(samples)):
            a, b = samples[max(i - 1, 0)][0], samples[min(i + 1, len(samples) - 1)][0]
            tangents.append((b - a).normalized())
        side = Vector((1, 0, 0)) if abs(tangents[0].x) < 0.8 else Vector((0, -1, 0))
        Xs = [(side - tangents[0] * side.dot(tangents[0])).normalized()]
        for i in range(1, len(samples)):
            q = tangents[i - 1].rotation_difference(tangents[i])
            X = q @ Xs[-1]
            Xs.append((X - tangents[i] * X.dot(tangents[i])).normalized())
        verts, faces = [], []
        for i, (c, sw, sh, so) in enumerate(samples):
            T, X = tangents[i], Xs[i]
            D = T.cross(X).normalized()
            for j in range(segs):
                ang = 2 * math.pi * j / segs
                ca, sa = math.cos(ang), math.sin(ang)
                x = sw * math.copysign(abs(ca) ** (2 / n), ca)
                d = sh * math.copysign(abs(sa) ** (2 / n), sa)
                verts.append(tuple(c + X * x + D * (d + so)))
        m = len(samples)
        for i in range(m - 1):
            for j in range(segs):
                jj = (j + 1) % segs
                faces.append((i * segs + j, i * segs + jj, (i + 1) * segs + jj, (i + 1) * segs + j))
        for i, rev in ((0, True), (m - 1, False)):
            ctr = len(verts)
            c, sw, sh, so = samples[i]
            T, X = tangents[i], Xs[i]
            verts.append(tuple(c + T.cross(X).normalized() * so + T * (-0.35 if rev else 0.35) * min(sw, sh)))
            for j in range(segs):
                jj = (j + 1) % segs
                f = (i * segs + j, i * segs + jj, ctr)
                faces.append(tuple(reversed(f)) if rev else f)
        me = bpy.data.meshes.new("sweep")
        me.from_pydata(verts, [], faces)
        me.validate()
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new("sweep", me)
        bpy.context.collection.objects.link(o)
        if subdiv:
            o.modifiers.new("sub", "SUBSURF").levels = subdiv
        return self._take(o, key, fuse)

    def tube(self, key, points, radii, n=2.4, flat=1.0, fuse=True):
        """A swept limb: like `limb`, but a firm rounded-square section (n) that can be flattened
        sideways (flat < 1), e.g. for hands and lapels."""
        return self.sweep(key, points, w=[r * flat for r in radii], h=list(radii), n=n, fuse=fuse)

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

    def fuse(self, key, voxel=None, smooth=None, keep=0.06):
        """Fuse a region into one surface, then decimate it to a game budget while keeping the
        smooth normals of the dense surface (transferred as custom normals), so the cel
        shader's hard light/shadow edge runs cleanly instead of wobbling over facets."""
        voxel = voxel or self.voxel
        smooth = self.smooth if smooth is None else smooth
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
        S.sweep("gown", [(s * 0.075, 0.06, 1.43), (s * 0.12, -0.06, 1.4), (s * 0.1, -0.15, 1.27), (s * 0.06, -0.175, 1.12), (s * 0.02, -0.18, 0.96)],
                w=[0.034, 0.042, 0.04, 0.036, 0.028], h=[0.026, 0.03, 0.026, 0.022, 0.018], n=2.4, fuse=False)
        # Sleeves: shoulder, elbow (slightly bent forward), wide cuff
        S.tube("gown", [(s * 0.2, 0, 1.3), (s * 0.29, 0.0, 1.12), (s * 0.3, -0.05, 0.95), (s * 0.29, -0.1, 0.84), (s * 0.29, -0.105, 0.8)], [0.075, 0.068, 0.07, 0.08, 0.085])
    # Belt and its hanging knot
    S.ring("gownBelt", (0, 0, 0.9), 0.22, 0.022, squash_y=0.74)
    S.tube("gownBelt", [(0.07, -0.17, 0.9), (0.1, -0.19, 0.8), (0.11, -0.19, 0.72)], [0.022, 0.02, 0.018])
    S.tube("gownBelt", [(0.07, -0.17, 0.9), (0.04, -0.19, 0.81), (0.04, -0.19, 0.74)], [0.022, 0.02, 0.018])
    S.blob("gownBelt", (0.07, -0.17, 0.9), (0.035, 0.025, 0.03))

    # Skin: head with a softly squared jaw, nose and ears, the V of the chest, hands, ankles
    head_c, head_r = (0, -0.01, 1.62), (0.175, 0.17, 0.2)
    S.blob("skin", head_c, head_r, fuse=False, seg=64)                         # one clean shape: no lumps on the face
    S.tube("skin", [(0, 0.0, 1.36), (0, -0.01, 1.5)], [0.07, 0.072], fuse=False)  # neck, hidden under the jaw
    nose = on_front(head_c, head_r, 0, 1.595)
    S.tube("skin", [nose + Vector((0, 0.02, 0.03)), nose + Vector((0, -0.015, -0.005))], [0.018, 0.026], fuse=False)
    for s in (-1, 1):
        S.blob("skin", (s * 0.17, 0.0, 1.61), (0.03, 0.04, 0.05), rot=(0, 0, s * 20), fuse=False)  # ears
        # Mitten hand: palm and a thumb, coming out of the cuff
        S.tube("skin", [(s * 0.29, -0.105, 0.84), (s * 0.29, -0.11, 0.77), (s * 0.285, -0.12, 0.71)], [0.04, 0.05, 0.042], flat=0.7)
        S.tube("skin", [(s * 0.28, -0.12, 0.78), (s * 0.262, -0.15, 0.75)], [0.02, 0.018])
        S.tube("skin", [(s * 0.1, 0.0, 0.07), (s * 0.1, 0.0, 0.16)], [0.04, 0.042])  # ankles
        S.tube("slipper", [(s * 0.1, 0.06, 0.04), (s * 0.1, -0.05, 0.04), (s * 0.105, -0.13, 0.035)], [0.05, 0.06, 0.05])

    # Bed-head hair: a cap plus tufts sticking out at angles, fused into one soft mass
    S.blob("hairDad", (0, 0.02, 1.69), (0.185, 0.18, 0.14))
    for x, y, z, dx, dy, dz in ((-0.12, -0.02, 1.76, -0.08, -0.02, 0.06), (-0.04, -0.05, 1.8, -0.02, -0.07, 0.06),
                                 (0.06, -0.03, 1.8, 0.04, -0.06, 0.07), (0.13, 0.0, 1.75, 0.09, 0.0, 0.05),
                                 (0.02, 0.08, 1.79, 0.0, 0.07, 0.06), (-0.1, 0.08, 1.75, -0.05, 0.08, 0.03)):
        S.tube("hairDad", [(x, y, z), (x + 0.6 * dx, y + 0.6 * dy, z + 0.6 * dz)], [0.06, 0.022])

    # Crisp details: eyes, brows, mouth
    for s in (-1, 1):
        e = on_front(head_c, head_r, s * 0.068, 1.63)
        # Modelled features use the "ink" keys so the game can hide them and draw the face instead (?face=drawn)
        S.blob("ink", e, (0.02, 0.012, 0.03), fuse=False)
        S.tube("inkBrow", [e + Vector((-s * 0.03, -0.012, 0.055)), e + Vector((s * 0.03, -0.012, 0.06))], [0.009, 0.007], fuse=False)
    # Moustache: a full, soft, slightly droopy bar under the nose, in his hair colour (stays modelled in both face styles)
    for s in (-1, 1):
        pts = [on_front(head_c, head_r, x, z) + Vector((0, -dy, 0)) for x, z, dy in
               ((s * 0.004, 1.568, 0.012), (s * 0.03, 1.564, 0.011), (s * 0.055, 1.552, 0.008), (s * 0.068, 1.536, 0.005))]
        S.tube("hairDad", pts, [0.024, 0.023, 0.018, 0.009], fuse=False)
    m = on_front(head_c, head_r, 0, 1.535)
    S.tube("ink", [m + Vector((-0.03, 0.006, 0.006)), m + Vector((0, -0.002, -0.002)), m + Vector((0.03, 0.006, 0.006))], [0.007, 0.008, 0.007], fuse=False)


def face(S, head_c, head_r, eye_z, eye_dx, eye_r=(0.02, 0.012, 0.03), mouth_z=None, smile=0.03, brow=True):
    """Modelled eyes, brows and a smile on the "ink" keys, so the game can swap them for a drawn face."""
    for s in (-1, 1):
        e = on_front(head_c, head_r, head_c[0] + s * eye_dx, eye_z)
        S.blob("ink", e, eye_r, fuse=False)
        if brow:
            S.limb("inkBrow", [e + Vector((-s * 0.028, -0.012, eye_r[2] + 0.025)), e + Vector((s * 0.028, -0.012, eye_r[2] + 0.03))],
                   [0.008, 0.006], fuse=False)
    if mouth_z is not None:
        m = on_front(head_c, head_r, head_c[0], mouth_z)
        S.limb("ink", [m + Vector((-smile, 0.006, 0.006)), m + Vector((0, -0.002, -0.002)), m + Vector((smile, 0.006, 0.006))],
               [0.006, 0.007, 0.006], fuse=False)


def head_basics(S, key, head_c, head_r, nose_z, ear_z, nose_r=0.022):
    """One clean head shape, a little nose, ears and a neck, all kept as separate smooth shapes."""
    S.blob(key, head_c, head_r, fuse=False, seg=64)
    n = on_front(head_c, head_r, head_c[0], nose_z)
    S.limb(key, [n + Vector((0, 0.02, 0.025)), n + Vector((0, -0.012, -0.004))], [nose_r * 0.7, nose_r], fuse=False)
    for s in (-1, 1):
        S.blob(key, (head_c[0] + s * head_r[0] * 0.97, head_c[1] + 0.01, ear_z), (0.028, 0.036, 0.045), rot=(0, 0, s * 20), fuse=False)


def pip(S):
    """Pip, about 6: 1.15 m, a big head, hair tuft, yellow T-shirt under blue dungarees, red wellies."""
    for s in (-1, 1):
        x = s * 0.075
        # Wellies: a leg tube and a rounded toe, fused into one boot
        S.tube("welly", [(x, 0.0, 0.03), (x, 0.0, 0.21)], [0.064, 0.066])
        S.tube("welly", [(x, 0.02, 0.045), (x, -0.06, 0.045), (x, -0.085, 0.05)], [0.06, 0.06, 0.05])
        S.tube("denim", [(x, 0.0, 0.17), (x, 0.0, 0.32), (s * 0.08, 0.0, 0.46)], [0.056, 0.058, 0.07])  # trouser legs
        # Arms: short sleeve, then a bare arm ending in a mitten hand with a thumb
        S.tube("pipShirt", [(s * 0.1, 0.0, 0.76), (s * 0.165, 0.0, 0.72), (s * 0.2, -0.01, 0.63)], [0.065, 0.06, 0.058])
        S.tube("skin", [(s * 0.2, -0.01, 0.64), (s * 0.22, -0.035, 0.52), (s * 0.23, -0.055, 0.46), (s * 0.232, -0.06, 0.42)],
               [0.04, 0.037, 0.046, 0.04], flat=0.85)
        S.tube("skin", [(s * 0.215, -0.07, 0.48), (s * 0.205, -0.09, 0.455)], [0.017, 0.015])
    # Body: a T-shirt torso, with the dungarees' seat and a bib over it
    S.lathe("pipShirt", [(0.0, 0.42), (0.15, 0.43), (0.158, 0.52), (0.155, 0.64), (0.135, 0.74), (0.08, 0.8), (0.0, 0.815)],
            squash_y=0.8, fuse=False, subdiv=2)
    S.lathe("denim", [(0.0, 0.36), (0.15, 0.37), (0.168, 0.44), (0.166, 0.53), (0.16, 0.56), (0.0, 0.565)],
            squash_y=0.82, fuse=False, subdiv=2)
    S.blob("denim", (0, -0.1, 0.6), (0.095, 0.03, 0.085), fuse=False)                    # bib
    S.blob("gownBelt", (0, -0.128, 0.6), (0.045, 0.008, 0.035), fuse=False)              # bib pocket
    for s in (-1, 1):                                                                     # straps over the shoulders
        S.tube("denim", [(s * 0.075, -0.115, 0.66), (s * 0.085, -0.1, 0.74), (s * 0.08, -0.03, 0.8), (s * 0.08, 0.07, 0.78), (s * 0.07, 0.12, 0.62)],
               [0.016, 0.016, 0.016, 0.016, 0.016], fuse=False)
        S.blob("bell", (s * 0.075, -0.13, 0.66), (0.012, 0.006, 0.012), fuse=False)       # buttons
    # Head: big and round, with a tufty mop of hair
    head_c, head_r = (0, 0, 0.95), (0.18, 0.17, 0.185)
    S.tube("skin", [(0, 0.0, 0.76), (0, 0.0, 0.84)], [0.05, 0.05], fuse=False)
    head_basics(S, "skin", head_c, head_r, nose_z=0.915, ear_z=0.93, nose_r=0.02)
    S.blob("hairPip", (0, 0.03, 1.01), (0.19, 0.18, 0.14))
    for x, y, z, dx, dy, dz in ((0.05, -0.04, 1.11, 0.02, -0.06, 0.08), (0.12, -0.02, 1.07, 0.08, -0.04, 0.05),
                                 (-0.06, -0.03, 1.1, -0.06, -0.05, 0.05), (-0.01, 0.08, 1.11, -0.02, 0.06, 0.06)):
        S.tube("hairPip", [(x, y, z), (x + dx, y + dy, z + dz)], [0.06, 0.02])
    face(S, head_c, head_r, eye_z=0.955, eye_dx=0.066, eye_r=(0.022, 0.012, 0.032), mouth_z=0.87, smile=0.032)


def grandma(S):
    """Grandma Rosa: 1.55 m, short and round, silver bun, plum cardigan, green apron, round glasses, watering can."""
    for s in (-1, 1):
        x = s * 0.1
        S.tube("mat", [(x, 0.03, 0.04), (x, -0.06, 0.04), (x, -0.12, 0.035)], [0.05, 0.06, 0.05])   # pink slippers
        S.tube("skinGran", [(x, 0.0, 0.06), (x, 0.0, 0.3)], [0.045, 0.05])                           # legs
        # Arms: plump cardigan sleeves with a cuff, then a hand
        S.tube("cardigan", [(s * 0.2, 0.0, 1.0), (s * 0.3, -0.01, 0.88), (s * 0.34, -0.04, 0.76), (s * 0.35, -0.07, 0.7)],
               [0.075, 0.07, 0.065, 0.068])
        S.tube("skinGran", [(s * 0.35, -0.075, 0.71), (s * 0.355, -0.085, 0.65), (s * 0.355, -0.09, 0.62)], [0.042, 0.052, 0.045], flat=0.7)
        S.tube("skinGran", [(s * 0.335, -0.115, 0.67), (s * 0.325, -0.14, 0.645)], [0.02, 0.018])
    # Body: cardigan over a skirt, a soft rounded-square section (not a ball): hem, hips, waist, bust, shoulders
    S.sweep("cardigan", [(0, 0, 0.25), (0, 0, 0.3), (0, 0, 0.5), (0, 0, 0.66), (0, 0, 0.82), (0, 0, 0.96), (0, 0, 1.04), (0, 0, 1.08)],
            w=[0.22, 0.26, 0.27, 0.25, 0.26, 0.24, 0.16, 0.06], h=[0.17, 0.2, 0.21, 0.195, 0.2, 0.17, 0.12, 0.05], n=2.6, fuse=False, subdiv=2)
    # Apron: a plate lying on the front, with a pocket
    S.sweep("apron", [(0, -0.2, 0.8), (0, -0.218, 0.55), (0, -0.207, 0.29)], w=[0.13, 0.22, 0.17], h=[0.018, 0.02, 0.016], n=2.4, fuse=False)
    S.sweep("apron", [(0, -0.236, 0.5), (0, -0.238, 0.42)], w=[0.075, 0.075], h=[0.008, 0.008], n=3, fuse=False)
    for z in (0.86, 0.96):
        S.blob("cream", (0, -0.2 if z < 0.9 else -0.18, z), (0.018, 0.01, 0.018), fuse=False)   # buttons
    # Head, hair and bun, glasses
    head_c, head_r = (0, 0, 1.25), (0.17, 0.16, 0.175)
    S.tube("skinGran", [(0, 0.0, 1.06), (0, 0.0, 1.14)], [0.06, 0.06], fuse=False)
    head_basics(S, "skinGran", head_c, head_r, nose_z=1.22, ear_z=1.23, nose_r=0.022)
    S.blob("hairGran", (0, 0.035, 1.31), (0.18, 0.17, 0.13))
    S.blob("hairGran", (0, 0.06, 1.46), (0.09, 0.085, 0.08))
    S.tube("hairGran", [(0, 0.04, 1.4), (0, 0.06, 1.44)], [0.06, 0.06])
    for s in (-1, 1):  # soft side waves
        S.blob("hairGran", (s * 0.14, 0.02, 1.3), (0.05, 0.08, 0.07))
    face(S, head_c, head_r, eye_z=1.255, eye_dx=0.062, eye_r=(0.017, 0.011, 0.024), mouth_z=1.165, smile=0.026)
    for s in (-1, 1):
        e = on_front(head_c, head_r, s * 0.062, 1.255)
        S.ring("eye", e + Vector((0, -0.02, 0)), 0.045, 0.0065, rot=(90, 0, 0), fuse=False)
        S.tube("eye", [e + Vector((s * 0.045, -0.018, 0.005)), Vector((s * 0.165, -0.01, 1.26))], [0.005, 0.005], fuse=False)
    S.tube("eye", [on_front(head_c, head_r, -0.018, 1.26) + Vector((0, -0.025, 0)), on_front(head_c, head_r, 0.018, 1.26) + Vector((0, -0.025, 0))],
           [0.006, 0.006], fuse=False)
    # Watering can in her right hand (her right is -X when she faces -Y)
    can = Vector((-0.42, -0.12, 0.42))
    S.lathe("teal", [(0.0, 0.0), (0.09, 0.0), (0.1, 0.02), (0.095, 0.16), (0.085, 0.18), (0.05, 0.19), (0.0, 0.19)], c=tuple(can), fuse=False, subdiv=2)
    S.tube("teal", [can + Vector((0.06, -0.04, 0.05)), can + Vector((0.09, -0.16, 0.16)), can + Vector((0.1, -0.24, 0.26))], [0.022, 0.016, 0.013], fuse=False)
    S.blob("teal", can + Vector((0.1, -0.255, 0.275)), (0.032, 0.022, 0.032), rot=(30, 0, 0), fuse=False)   # rose
    S.tube("teal", [can + Vector((0.0, 0.06, 0.17)), can + Vector((0.02, 0.04, 0.3)), Vector((-0.355, -0.09, 0.64)) + Vector((0, 0, 0.0)),
                    can + Vector((0.03, -0.06, 0.17))], [0.014, 0.014, 0.014, 0.014], fuse=False)  # handle up into her hand


def biscuit(S):
    """Biscuit: a friendly mid-size dog, 60 cm at the shoulder: deep chest, tucked waist, strong hind
    legs with a bend at the hock, floppy ears, cream muzzle, chest and socks.
    Body and limbs are swept shapes (shaped cross-sections along curved spines), not balls."""
    S.smooth = 20
    # Torso, back to front: rump, tucked waist, deep chest hanging low, up into the shoulders
    S.sweep("dogCoat", [(0, 0.4, 0.53), (0, 0.3, 0.515), (0, 0.15, 0.505), (0, 0.0, 0.495), (0, -0.15, 0.49), (0, -0.28, 0.51), (0, -0.36, 0.54)],
            w=[0.05, 0.12, 0.115, 0.12, 0.145, 0.125, 0.085], h=[0.05, 0.11, 0.095, 0.11, 0.15, 0.14, 0.09],
            off=[0.0, 0.0, 0.012, 0.0, -0.035, -0.02, 0.0], n=2.5)
    S.sweep("dogCoat", [(0, -0.3, 0.53), (0, -0.37, 0.59), (0, -0.42, 0.65)], w=[0.1, 0.09, 0.085], h=[0.1, 0.09, 0.085], n=2.3)   # neck
    for s in (-1, 1):
        x = s * 0.095
        # Front leg: shoulder into a straight, slightly squared foreleg, with a cream sock and a flat paw
        S.sweep("dogCoat", [(x, -0.2, 0.46), (x, -0.22, 0.3), (x, -0.23, 0.16), (x, -0.235, 0.1)], w=[0.065, 0.05, 0.044, 0.043], h=[0.08, 0.055, 0.045, 0.044], n=2.5)
        S.sweep("cream", [(x, -0.235, 0.125), (x, -0.237, 0.05)], w=[0.046, 0.048], h=[0.047, 0.049], n=2.5, fuse=False)
        S.sweep("cream", [(x, -0.2, 0.03), (x, -0.25, 0.03), (x, -0.295, 0.026)], w=[0.045, 0.05, 0.034], h=[0.03, 0.03, 0.017], n=2.6, fuse=False)
        # Hind leg: a broad, flat thigh plate off the rump down to a forward knee, the shin back to the hock, then the foot
        x = s * 0.105
        S.sweep("dogCoat", [(s * 0.095, 0.27, 0.5), (x, 0.225, 0.39), (x, 0.2, 0.29)], w=[0.06, 0.065, 0.05], h=[0.1, 0.095, 0.055], n=2.4)
        S.sweep("dogCoat", [(x, 0.2, 0.3), (x, 0.265, 0.18), (x, 0.29, 0.13), (x, 0.285, 0.09)], w=[0.05, 0.041, 0.04, 0.04], h=[0.055, 0.042, 0.038, 0.04], n=2.5)
        S.sweep("cream", [(x, 0.285, 0.115), (x, 0.285, 0.05)], w=[0.042, 0.044], h=[0.043, 0.045], n=2.5, fuse=False)
        S.sweep("cream", [(x, 0.32, 0.03), (x, 0.27, 0.03), (x, 0.23, 0.026)], w=[0.04, 0.046, 0.032], h=[0.028, 0.028, 0.016], n=2.6, fuse=False)
    S.sweep("dogCoat", [(0, 0.38, 0.55), (0, 0.44, 0.63), (0, 0.5, 0.74)], w=[0.04, 0.032, 0.016], h=[0.04, 0.032, 0.016], n=2.0)  # tail, up and happy
    S.sweep("cream", [(0, -0.33, 0.52), (0, -0.37, 0.43), (0, -0.33, 0.33)], w=[0.06, 0.08, 0.05], h=[0.03, 0.035, 0.02], n=2.4, fuse=False)  # chest
    head_c, head_r = (0, -0.46, 0.67), (0.16, 0.15, 0.15)
    S.blob("dogCoat", head_c, head_r, fuse=False, seg=64)
    S.sweep("cream", [(0, -0.52, 0.625), (0, -0.6, 0.615), (0, -0.68, 0.62)], w=[0.085, 0.085, 0.06], h=[0.07, 0.068, 0.05], n=2.6, fuse=False)  # muzzle
    S.blob("eye", (0, -0.715, 0.645), (0.033, 0.024, 0.025), fuse=False)                                          # nose
    S.limb("eye", [(-0.03, -0.69, 0.575), (0, -0.703, 0.567), (0.03, -0.69, 0.575)], [0.005, 0.006, 0.005], fuse=False)  # mouth
    for s in (-1, 1):
        # Floppy ears: a narrow fold at the top of the head widening into a soft lobe that hangs against the cheek
        S.sweep("dogCoat", [(s * 0.12, -0.44, 0.78), (s * 0.155, -0.445, 0.72), (s * 0.17, -0.44, 0.64), (s * 0.165, -0.43, 0.56)],
                w=[0.012, 0.02, 0.024, 0.016], h=[0.025, 0.045, 0.055, 0.03], n=2.2, fuse=False)
        e = on_front(head_c, head_r, s * 0.075, 0.71)
        S.blob("ink", e + Vector((0, 0.004, 0)), (0.022, 0.012, 0.03), rot=(0, 0, s * 25), fuse=False)
    S.ring("teal", (0, -0.36, 0.56), 0.12, 0.022, rot=(65, 0, 0))                                                 # collar
    S.blob("bell", (0, -0.45, 0.47), (0.03, 0.01, 0.035), fuse=False)                                             # tag


def duchess(S):
    """Duchess: a slim, upright, sitting cat, 45 cm to the ear tips, tail curling round, bell collar.
    Body and limbs are swept shapes (shaped cross-sections along curved spines), not balls."""
    S.voxel = 0.0025
    S.smooth = 20
    # Torso: a pear from the side, wide and deep at the rump, narrowing up through the chest into the neck
    S.sweep("catCoat", [(0, 0.12, 0.03), (0, 0.06, 0.12), (0, -0.005, 0.22), (0, -0.04, 0.31), (0, -0.05, 0.4)],
            w=[0.05, 0.095, 0.075, 0.058, 0.048], h=[0.05, 0.1, 0.075, 0.06, 0.05], n=2.6, off=[0.0, 0.025, 0.0, 0.0, 0.0])
    for s in (-1, 1):
        # Hind leg, folded: a broad, flat thigh plate on the side of the rump (thin sideways, long front-to-back)
        S.sweep("catCoat", [(s * 0.075, 0.1, 0.17), (s * 0.088, 0.045, 0.11), (s * 0.093, -0.035, 0.06)],
                w=[0.03, 0.04, 0.026], h=[0.05, 0.075, 0.03], n=2.4)
        # Shin running back to the hock, then the foot forward along the floor with white toes
        S.sweep("catCoat", [(s * 0.094, -0.035, 0.055), (s * 0.098, 0.04, 0.03), (s * 0.1, 0.085, 0.025)], w=[0.026, 0.024, 0.022], h=[0.024, 0.02, 0.018], n=2.6)
        S.sweep("catCoat", [(s * 0.1, 0.085, 0.022), (s * 0.1, 0.02, 0.02), (s * 0.1, -0.01, 0.02)], w=[0.022, 0.025, 0.026], h=[0.018, 0.018, 0.019], n=2.6)
        S.sweep("catBib", [(s * 0.1, -0.005, 0.02), (s * 0.1, -0.04, 0.019), (s * 0.1, -0.06, 0.017)], w=[0.027, 0.028, 0.018], h=[0.02, 0.018, 0.01], n=2.6, fuse=False)
        # Front legs: shoulder, elbow, a straight foreleg; deeper than wide, firm-edged
        S.sweep("catCoat", [(s * 0.04, -0.045, 0.27), (s * 0.045, -0.075, 0.18), (s * 0.045, -0.095, 0.1), (s * 0.045, -0.1, 0.07)],
                w=[0.032, 0.026, 0.022, 0.021], h=[0.045, 0.032, 0.024, 0.023], n=2.4)
        # White sock and paw: up the lower foreleg, then a flat, wide paw on the floor
        S.sweep("catBib", [(s * 0.045, -0.1, 0.085), (s * 0.045, -0.104, 0.035)], w=[0.024, 0.025], h=[0.026, 0.027], n=2.4, fuse=False)
        S.sweep("catBib", [(s * 0.045, -0.095, 0.02), (s * 0.045, -0.125, 0.018), (s * 0.045, -0.15, 0.016)], w=[0.026, 0.029, 0.02], h=[0.02, 0.018, 0.01], n=2.6, fuse=False)
    # Neck into the head
    S.sweep("catCoat", [(0, -0.035, 0.32), (0, -0.045, 0.37), (0, -0.05, 0.41)], w=[0.05, 0.045, 0.042], h=[0.045, 0.04, 0.04], n=2.4)
    # Tail: grows from the base of the back, sweeps round on the floor, rises in a soft S and curls at the tip
    S.sweep("catCoat", [(0, 0.12, 0.05), (0.03, 0.19, 0.035), (0.07, 0.235, 0.08), (0.085, 0.245, 0.2),
                        (0.065, 0.235, 0.31), (0.025, 0.21, 0.39), (-0.015, 0.185, 0.415), (-0.035, 0.17, 0.4)],
            w=[0.03, 0.028, 0.026, 0.024, 0.022, 0.02, 0.018, 0.012], h=[0.03, 0.028, 0.026, 0.024, 0.022, 0.02, 0.018, 0.012], n=2.0)
    # White bib: a thin plate down the front of the chest
    S.sweep("catBib", [(0, -0.085, 0.33), (0, -0.095, 0.26), (0, -0.08, 0.17)], w=[0.03, 0.048, 0.035], h=[0.012, 0.014, 0.01], n=2.2, off=[-0.0, -0.0, -0.0], fuse=False)
    head_c, head_r = (0, -0.06, 0.42), (0.085, 0.074, 0.072)
    S.blob("catCoat", head_c, head_r, fuse=False, seg=64)
    S.sweep("catBib", [(0, -0.09, 0.405), (0, -0.12, 0.4), (0, -0.14, 0.398)], w=[0.04, 0.042, 0.03], h=[0.026, 0.025, 0.016], n=2.6, fuse=False)  # muzzle
    S.blob("mat", (0, -0.142, 0.414), (0.01, 0.007, 0.008), fuse=False)                                            # pink nose
    for s in (-1, 1):
        # Ears: flattened front-to-back triangles, leaning out a little, with a pink inside
        S.limb("catCoat", [(s * 0.045, -0.055, 0.465), (s * 0.06, -0.055, 0.53)], [0.034, 0.003], fuse=False, squash=(1.0, 0.5, 1.0))
        S.limb("mat", [(s * 0.047, -0.067, 0.475), (s * 0.057, -0.066, 0.515)], [0.018, 0.002], fuse=False, squash=(1.0, 0.35, 1.0))
        e = on_front(head_c, head_r, s * 0.03, 0.432)
        S.blob("ink", e, (0.016, 0.008, 0.006), fuse=False)                                                        # half-closed lids
    S.ring("collarRed", (0, -0.045, 0.365), 0.056, 0.01, rot=(75, 0, 0), fuse=False)
    S.blob("bell", (0, -0.104, 0.338), (0.016, 0.016, 0.016), fuse=False)


def bubbles(S):
    """Bubbles: a round goldfish, 6 cm long, with a huge flowing tail, floating at 12 cm. Too small to fuse:
    each part is one smooth shape."""
    z = 0.12
    S.blob("fish", (0, 0, z), (0.018, 0.03, 0.024), fuse=False)
    S.blob("fin", (0, 0.04, z + 0.008), (0.004, 0.026, 0.02), rot=(-20, 0, 0), fuse=False)
    S.blob("fin", (0, 0.04, z - 0.01), (0.004, 0.024, 0.016), rot=(25, 0, 0), fuse=False)
    S.blob("fin", (0, 0.0, z + 0.025), (0.003, 0.016, 0.01), rot=(15, 0, 0), fuse=False)
    for s in (-1, 1):
        S.blob("fin", (s * 0.018, -0.005, z - 0.008), (0.003, 0.01, 0.006), rot=(0, 0, s * 25), fuse=False)
        S.blob("eye", (s * 0.012, -0.02, z + 0.006), (0.004, 0.003, 0.005), fuse=False)


SCULPTED = {"pip": pip, "dad": dad, "grandma": grandma, "biscuit": biscuit, "duchess": duchess, "bubbles": bubbles}
