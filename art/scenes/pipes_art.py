"""The pipes level's art (level 2): the brick junction chamber, pipe joints, socks, the high ledge,
caps and grates, the garden at the outfall, and the lost things. Exported as one glTF.

Usage (from the art/ folder):
    python scenes/pipes_art.py layouts/pipes.json ../public/models/pipes.glb

Storybook scale (pipes 35 cm across, the duck 14 cm), 1 Blender unit = 10 cm, Blender axes = the
game's level axes (src/pipes.ts), so the chamber's pieces are modelled where they stand. Small props
are modelled at the origin and placed by the game.

Colours live in vertex colours (linear), never textures: the game lights the static pieces by baking
its glowing-water lights into those colours (src/pipesLight.ts), and lights the moving ones (socks,
lost things) with its scene lights. Nothing here sets the lighting, only the paint.
Cosy, never dark or scary: warm bricks, cream mortar, brass rivets, stripy socks, moss.
"""
import sys, os, math, json, random
import bpy, bmesh
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import style

LAYOUT_TEXT = open(sys.argv[1] if len(sys.argv) > 1 else "layouts/pipes.json").read()
LAYOUT = json.loads(LAYOUT_TEXT)


def layout_stamp(text):
    """FNV-1a of the layout's JSON, as src/pipesLayout.ts layoutStamp(): a test checks the model was exported from the current layout."""
    h = 0x811C9DC5
    for ch in text:
        h = ((h ^ ord(ch)) * 0x01000193) & 0xFFFFFFFF
    return f"layout-{h:08x}"
OUT = sys.argv[2] if len(sys.argv) > 2 else "../public/models/pipes.glb"

PAINT = {
    # Bricks: warm terracotta, a few lighter and darker ones; arches round the pipe mouths a little paler
    "brick": ["#C8704F", "#BF6648", "#D07A58", "#B35E44", "#CC7553", "#D98A66"],
    "arch": ["#DB8E6B", "#D48464", "#E19A77"],
    "mortar": "#E3CDAE",
    "coping": "#EADBC0",
    "copingDark": "#D9C7A8",
    "ledge": "#D8B48E",       # the ledge's slab: a warm sandstone, so it reads against the pale coping
    "wet": "#5E9A8E",          # the damp line just above the water: a soft teal, never grime
    "moss": ["#7DB065", "#8FBE6E", "#6CA35B"],
    "iron": "#6F8090", "brass": "#E0B65C", "plastic": "#EFE8DA", "plasticLip": "#DCD3C2", "clay": "#C27A57", "clayLip": "#B06A4A",
    "chrome": "#DCE4EA", "chromeDark": "#A9B6C0",
    "sock": "#E8796B", "sockStripe": "#FFF1DC", "sockToe": "#F2C14E",
    "grate": "#56626E", "grateSlot": "#1F2A3A",
    "sink": "#FFF6D8", "glass": "#CFEFF6", "laundryA": "#F49AC1", "laundryB": "#FFD36E", "laundryC": "#8FC8F0",
    "grass": ["#7CC06A", "#93D07A", "#6AAE5C", "#A6DC86"], "petal": "#FFF8E8", "flower": "#FFD86B",
    "razor": "#5B8FD6", "razorDark": "#3F6FB8", "spoon": "#D3DADF", "clip": "#E77FB0", "clipBow": "#F6A8CC",
    "marble": "#4FB3A5", "marbleSwirl": "#F4FBF8",
}
rnd = random.Random(11)


def lin(hexcode):
    return (*style.srgb_to_linear(hexcode), 1.0)


# ---------------------------------------------------------------- mesh building
class Builder:
    """Collects faces into one bmesh, each face painted one colour."""

    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.float_color.new("Col")

    def paint(self, faces, hexcode):
        c = lin(hexcode)
        for f in faces:
            for l in f.loops:
                l[self.col] = c

    def add(self, other_bm, hexcode=None, matrix=None):
        """Merge a little bmesh in, painted (or keeping its own paint)."""
        if matrix is not None:
            bmesh.ops.transform(other_bm, matrix=matrix, verts=other_bm.verts)
        tmp = bpy.data.meshes.new("tmp")
        other_bm.to_mesh(tmp)
        n0 = len(self.bm.faces)
        self.bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
        self.bm.faces.ensure_lookup_table()
        new = self.bm.faces[n0:]
        if hexcode:
            self.paint(new, hexcode)
        return new

    def box(self, lo, hi, hexcode, bevel=0.05):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        size = Vector(hi) - Vector(lo)
        centre = (Vector(hi) + Vector(lo)) / 2
        bmesh.ops.scale(bm, vec=size, verts=bm.verts)
        if bevel > 0:
            b = min(bevel, min(size) * 0.45)
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=b, segments=1, affect="EDGES", profile=0.5)
        bmesh.ops.translate(bm, vec=centre, verts=bm.verts)
        out = self.add(bm, hexcode)
        bm.free()
        return out

    def finish(self, name, smooth=False):
        me = bpy.data.meshes.new(name)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for p in me.polygons:
            p.use_smooth = smooth
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        me.color_attributes.active_color = me.color_attributes["Col"]
        me.color_attributes.render_color_index = me.color_attributes.active_color_index
        return ob


def tube_bm(spine, radii, colours, seg=16, cap_start=True, cap_end=True):
    """A soft tube along a spine of points, with a radius and colour at each ring. Returns the bmesh."""
    bm = bmesh.new()
    col = bm.loops.layers.float_color.new("Col")
    rings = []
    up = Vector((0, 1, 0))
    for i, p in enumerate(spine):
        t = (spine[min(i + 1, len(spine) - 1)] - spine[max(i - 1, 0)]).normalized()
        if abs(t.dot(up)) > 0.95:
            up = Vector((1, 0, 0))
        n = t.cross(up).normalized()
        bnrm = t.cross(n).normalized()
        ring = [bm.verts.new(p + radii[i] * (math.cos(a) * n + math.sin(a) * bnrm)) for a in (2 * math.pi * k / seg for k in range(seg))]
        rings.append(ring)
    def face(vs, c):
        f = bm.faces.new(vs)
        for l in f.loops:
            l[col] = lin(c)
    for i in range(len(rings) - 1):
        for k in range(seg):
            face([rings[i][k], rings[i][(k + 1) % seg], rings[i + 1][(k + 1) % seg], rings[i + 1][k]], colours[i])
    if cap_start:
        face(list(reversed(rings[0])), colours[0])
    if cap_end:
        face(rings[-1], colours[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def ring_bm(r_in, r_out, width, seg=40, axis="Y"):
    """A flat band (washer shape, `width` thick) round an axis through the origin."""
    bm = bmesh.new()
    rows = []
    for (r, y) in ((r_out, -width / 2), (r_out, width / 2), (r_in, width / 2), (r_in, -width / 2)):
        rows.append([bm.verts.new((r * math.cos(2 * math.pi * k / seg), y, r * math.sin(2 * math.pi * k / seg))) for k in range(seg)])
    for a in range(4):
        r0, r1 = rows[a], rows[(a + 1) % 4]
        for k in range(seg):
            bm.faces.new([r0[k], r0[(k + 1) % seg], r1[(k + 1) % seg], r1[k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if axis == "Z":
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "X"), verts=bm.verts)
    return bm


def dome_bm(r, seg=8):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=4, radius=r)
    return bm


# ---------------------------------------------------------------- the chamber
C = LAYOUT["chamber"]
WALL_BOTTOM, WALL_TOP = C["z"] - 1.0, C["z"] + 6.4
CUT_TOP = C["z"] + 0.2          # a cut-away wall stops here (a low brick parapet with its coping)
COURSE, BRICK, MORTAR, DEPTH = 0.6, 1.5, 0.08, 0.16
RING = 0.45                     # the brick arch round each pipe mouth
WALLS = {
    # wall: (origin, along, inward normal, length)
    "N": (Vector((C["minX"], C["maxY"], 0)), Vector((1, 0, 0)), Vector((0, -1, 0)), C["maxX"] - C["minX"]),
    "S": (Vector((C["minX"], C["minY"], 0)), Vector((1, 0, 0)), Vector((0, 1, 0)), C["maxX"] - C["minX"]),
    "W": (Vector((C["minX"], C["minY"], 0)), Vector((0, 1, 0)), Vector((1, 0, 0)), C["maxY"] - C["minY"]),
    "E": (Vector((C["maxX"], C["minY"], 0)), Vector((0, 1, 0)), Vector((-1, 0, 0)), C["maxY"] - C["minY"]),
}
LEDGE = LAYOUT["ledge"]
LEDGE_SLAB = 0.22
PILASTER = 0.45


def slim(m):
    """A stub, or a narrow pipe (the gutter's downpipe): a slim collar and no brick arch, so it tucks in under the ledge."""
    return m["stub"] or m["r"] < 1.2


def mouths_on(wall):
    out = []
    for m in LAYOUT["mouths"]:
        if m["wall"] != wall:
            continue
        o, along, _, _ = WALLS[wall]
        u = (Vector((m["x"], m["y"], 0)) - o).dot(along)
        ring = 0.14 if slim(m) else RING   # the gutter's narrow downpipe gets a slim collar, tucked under the ledge
        out.append({"u": u, "v": m["z"], "r": m["r"], "ring": ring, "m": m})
    return out


def blocked(wall):
    """Spans along a wall kept clear of bricks at a height range: pipe mouths, plus the ledge's pilasters."""
    spans = []
    if wall == "S":
        x0 = LEDGE["minX"] - C["minX"]
        x1 = LEDGE["maxX"] - C["minX"]
        spans.append(((x0, x0 + PILASTER), (WALL_BOTTOM, LEDGE["z"])))
        spans.append(((x1 - PILASTER, x1), (WALL_BOTTOM, LEDGE["z"])))
    return spans


def free_runs(length, v0, v1, holes, extra):
    """Intervals of a course (v0..v1) not covered by any round hole (radius r + ring) or blocked span."""
    cuts = []
    for h in holes:
        # Bricks run up to the arch at the course's middle height, so they tuck in behind its (prouder) wedges with
        # no gap; but never into the opening itself, where the course's nearest edge is widest
        R = h["r"] + h["ring"]
        dv_mid = abs((v0 + v1) / 2 - h["v"])
        dv_near = 0 if v0 <= h["v"] <= v1 else min(abs(v0 - h["v"]), abs(v1 - h["v"]))
        w = math.sqrt(R * R - dv_mid * dv_mid) if dv_mid < R else 0.0
        inner = h["r"] + 0.12
        if dv_near < inner:
            w = max(w, math.sqrt(inner * inner - dv_near * dv_near))
        if w > 0:
            cuts.append((h["u"] - w, h["u"] + w))
    for (a, b), (z0, z1) in extra:
        if v1 > z0 and v0 < z1:
            cuts.append((a, b))
    runs = [(0.0, length)]
    for a, b in sorted(cuts):
        nxt = []
        for s, e in runs:
            if b <= s or a >= e:
                nxt.append((s, e))
            else:
                if a > s:
                    nxt.append((s, a))
                if b < e:
                    nxt.append((b, e))
        runs = nxt
    return runs


def to_world(wall, u, v, d):
    o, along, n, _ = WALLS[wall]
    return o + along * u + n * d + Vector((0, 0, v))


def wall_piece(wall, top, name):
    """One wall: mortar behind, chamfered bricks in running bond, an arch round each mouth, coping on top."""
    W = Builder()
    o, along, n, length = WALLS[wall]
    holes = mouths_on(wall)
    extra = blocked(wall)
    k = 0
    v = WALL_BOTTOM
    while v < top - 1e-6:
        v1 = min(v + COURSE, top)
        for s, e in free_runs(length, v, v1, holes, extra):
            u = s - (BRICK / 2 if k % 2 else 0)
            while u < e - 1e-6:
                a, b = max(u, s), min(u + BRICK, e)
                if b - a > 0.28:
                    p0 = to_world(wall, a + MORTAR / 2, v + MORTAR / 2, 0)
                    p1 = to_world(wall, b - MORTAR / 2, v1 - MORTAR / 2, DEPTH * (0.85 + 0.3 * rnd.random()))
                    lo = Vector(map(min, p0, p1)); hi = Vector(map(max, p0, p1))
                    colour = rnd.choice(PAINT["brick"])
                    if v1 <= C["z"] + 0.5 and v1 > C["z"]:
                        colour = PAINT["wet"] if rnd.random() < 0.55 else colour
                    W.box(lo, hi, colour, bevel=0.05)
                u += BRICK
        k += 1
        v = v1
    # Mortar: a flat backing on the wall's plane with round holes for the mouths (a grid, cells inside a mouth left out)
    cell = 0.2
    nu, nv = int(math.ceil(length / cell)), int(math.ceil((top - WALL_BOTTOM) / cell))
    bm = bmesh.new()
    grid = {}
    def vert(i, j):
        if (i, j) not in grid:
            grid[(i, j)] = bm.verts.new(to_world(wall, min(i * cell, length), min(WALL_BOTTOM + j * cell, top), -0.01))
        return grid[(i, j)]
    for i in range(nu):
        for j in range(nv):
            cu, cv = (i + 0.5) * cell, WALL_BOTTOM + (j + 0.5) * cell
            # cells near a mouth are left to its smooth mortar ring (below), which they overlap a little
            if any((cu - h["u"]) ** 2 + (cv - h["v"]) ** 2 < (h["r"] + h["ring"] + 0.05) ** 2 for h in holes):
                continue
            f = bm.faces.new([vert(i, j), vert(i + 1, j), vert(i + 1, j + 1), vert(i, j + 1)])
            if f.normal.dot(n) < 0:
                f.normal_flip()
    W.add(bm, PAINT["mortar"])
    bm.free()
    # A smooth mortar ring round each mouth, from just inside the pipe out past the arch, so no gaps show
    for h in holes:
        bm = bmesh.new()
        seg, r0, r1 = 48, h["r"] - 0.03, h["r"] + h["ring"] + 0.35
        ring_pts = [[bm.verts.new(to_world(wall, h["u"] + r * math.cos(2 * math.pi * k / seg), min(max(h["v"] + r * math.sin(2 * math.pi * k / seg), WALL_BOTTOM), top), -0.008))
                     for k in range(seg)] for r in (r0, r1)]
        for k in range(seg):
            f = bm.faces.new([ring_pts[0][k], ring_pts[0][(k + 1) % seg], ring_pts[1][(k + 1) % seg], ring_pts[1][k]])
            if f.normal.dot(n) < 0:
                f.normal_flip()
        W.add(bm, PAINT["mortar"])
        bm.free()
    # The arch round each mouth: a full ring of wedge bricks (only where the wall reaches)
    for h in holes:
        if slim(h["m"]):
            continue
        rm = h["r"] + h["ring"] / 2
        count = max(10, round(2 * math.pi * rm / 0.55))
        others = [o for o in holes if o is not h and not slim(o["m"]) and holes.index(o) < holes.index(h)]
        for i in range(count):
            a0 = 2 * math.pi * i / count + 0.012
            a1 = 2 * math.pi * (i + 1) / count - 0.012
            umid = h["u"] + rm * math.cos((a0 + a1) / 2)
            vmid = h["v"] + rm * math.sin((a0 + a1) / 2)
            if vmid > top - 0.1 or vmid < WALL_BOTTOM:
                continue
            # Where two arches meet, the first one laid stays whole and this one stops against it
            if any((umid - o["u"]) ** 2 + (vmid - o["v"]) ** 2 < (o["r"] + o["ring"] + 0.25) ** 2 for o in others):
                continue
            bm = bmesh.new()
            pts = []
            d = DEPTH * 1.4  # prouder than any brick, so brick ends tuck in behind it
            for (r, a) in ((h["r"], a0), (h["r"] + h["ring"], a0), (h["r"] + h["ring"], a1), (h["r"], a1)):
                pts.append((h["u"] + r * math.cos(a), h["v"] + r * math.sin(a)))
            vs = [bm.verts.new(to_world(wall, uu, vv, 0)) for uu, vv in pts] + [bm.verts.new(to_world(wall, uu, vv, d)) for uu, vv in pts]
            for f in ([0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]):
                bm.faces.new([vs[x] for x in f])
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bmesh.ops.bevel(bm, geom=[e for e in bm.edges], offset=0.035, segments=1, affect="EDGES", profile=0.5)
            W.add(bm, rnd.choice(PAINT["arch"]))
            bm.free()
    # Coping along the top: pale stone slabs, a little proud of the wall
    u = 0.0
    while u < length - 1e-6:
        e = min(u + 1.2, length)
        p0 = to_world(wall, u + 0.02, top, -0.05)
        p1 = to_world(wall, e - 0.02, top + 0.14, DEPTH + 0.1)
        W.box(Vector(map(min, p0, p1)), Vector(map(max, p0, p1)), PAINT["coping"] if rnd.random() < 0.7 else PAINT["copingDark"], bevel=0.04)
        u = e
    # Moss on the tops, here and there
    for _ in range(int(length / 4)):
        uu = 0.4 + rnd.random() * (length - 0.8)
        moss_tuft(W, to_world(wall, uu, top + 0.14, DEPTH / 2), 0.09 + 0.06 * rnd.random())
    return W.finish(name)


def moss_tuft(W, at, size):
    for _ in range(3):
        bm = dome_bm(size * (0.6 + 0.5 * rnd.random()), seg=7)
        bmesh.ops.scale(bm, vec=(1, 1, 0.55), verts=bm.verts)
        off = Vector(((rnd.random() - 0.5) * size * 1.6, (rnd.random() - 0.5) * size * 1.6, 0))
        bmesh.ops.translate(bm, vec=at + off, verts=bm.verts)
        W.add(bm, rnd.choice(PAINT["moss"]))
        bm.free()


def mouth_collars():
    """A collar where each pipe meets the wall, in the pipe's own material: always shown, even when its wall is cut away."""
    for m in LAYOUT["mouths"]:
        W = Builder()
        o, along, n, _ = WALLS[m["wall"]]
        r = m["r"]
        kind = m["kind"]
        width, r_in, r_out = {"iron": (0.34, r - 0.02, r + 0.16), "plastic": (0.22, r - 0.02, r + 0.1), "clay": (0.5, r - 0.02, r + 0.24)}[kind]
        if slim(m):
            width, r_in, r_out = 0.3, r - 0.02, r + 0.08
        bm = ring_bm(r_in, r_out, width, seg=40)
        colour = {"iron": PAINT["iron"], "plastic": PAINT["plastic"], "clay": PAINT["clay"]}[kind]
        # Orient: the band's axis (local y) along the wall's normal; centre just proud of the wall
        basis = Matrix((along, n, Vector((0, 0, 1)))).transposed().to_4x4()
        centre = Vector((m["x"], m["y"], m["z"])) + n * (width / 2 - 0.02)
        W.add(bm, colour, matrix=Matrix.Translation(centre) @ basis)
        bm.free()
        if kind == "iron":
            for i in range(10):
                a = 2 * math.pi * i / 10 + 0.3
                p = centre + n * (width / 2) + (math.cos(a) * along + math.sin(a) * Vector((0, 0, 1))) * (r_in + r_out) / 2
                bm = dome_bm(0.07)
                bmesh.ops.translate(bm, vec=p, verts=bm.verts)
                W.add(bm, PAINT["brass"])
                bm.free()
        W.finish(f"mouth_{m['name']}")


def ledge():
    """The high ledge: a pale stone shelf on two brick pilasters with stepped corbels, moss along its back."""
    W = Builder()
    L = LEDGE
    y0 = L["minY"]
    # Pilasters: brick courses from below the water up to the slab
    for x0 in (L["minX"], L["maxX"] - PILASTER):
        v, k = WALL_BOTTOM, 0
        while v < L["z"] - LEDGE_SLAB - 1e-6:
            v1 = min(v + COURSE, L["z"] - LEDGE_SLAB)
            # Corbels: the top two courses step out towards the slab's front edge
            top_steps = L["z"] - LEDGE_SLAB - v1
            depth = PILASTER if top_steps > COURSE * 1.5 else (L["maxY"] - y0) * (0.55 if top_steps > 0.2 else 0.92)
            colour = rnd.choice(PAINT["brick"])
            if v1 <= C["z"] + 0.5 and v1 > C["z"]:
                colour = PAINT["wet"]
            W.box((x0 + 0.03, y0 - 0.02, v + MORTAR / 2), (x0 + PILASTER - 0.03, y0 + depth, v1 - MORTAR / 2), colour, bevel=0.05)
            W.box((x0 + 0.06, y0 - 0.03, v), (x0 + PILASTER - 0.06, y0 + depth - 0.05, v1), PAINT["mortar"], bevel=0)
            v, k = v1, k + 1
    # The slab, a little overhang at the front and ends
    W.box((L["minX"] - 0.08, y0 - 0.05, L["z"] - LEDGE_SLAB), (L["maxX"] + 0.08, L["maxY"] + 0.1, L["z"]), PAINT["ledge"], bevel=0.05)
    # Moss in the back corner of the slab, and trailing over the front edge in a couple of places
    for x in (L["minX"] + 0.35, L["maxX"] - 0.45):
        moss_tuft(W, Vector((x, y0 + 0.15, L["z"])), 0.1)
    moss_tuft(W, Vector((L["maxX"] - 0.2, L["maxY"] + 0.05, L["z"] - 0.02)), 0.08)
    W.finish("ledge")


# ---------------------------------------------------------------- pipe joints (instanced along the pipes by the game)
def joints():
    R = LAYOUT["radius"]
    # Iron: a ridge band with brass rivets on its inner face
    W = Builder()
    bm = ring_bm(R - 0.12, R + 0.02, 0.3, seg=32)
    W.add(bm, PAINT["iron"]); bm.free()
    for i in range(10):
        a = 2 * math.pi * (i + 0.5) / 10
        bm = dome_bm(0.07, seg=6)
        bmesh.ops.translate(bm, vec=Vector((math.cos(a), 0, math.sin(a))) * (R - 0.12), verts=bm.verts)
        W.add(bm, PAINT["brass"]); bm.free()
    W.finish("joint_iron")
    # Plastic: a slim push-fit lip
    W = Builder()
    bm = ring_bm(R - 0.06, R + 0.02, 0.14, seg=32)
    W.add(bm, PAINT["plasticLip"]); bm.free()
    W.finish("joint_plastic")
    # Clay: a wide socket step
    W = Builder()
    bm = ring_bm(R - 0.15, R + 0.02, 0.5, seg=32)
    W.add(bm, PAINT["clayLip"]); bm.free()
    W.finish("joint_clay")


# ---------------------------------------------------------------- socks (flat, lying unfolded: Peter's pick)
def sock(name):
    """A sock lying flat and unfolded, the shape anyone knows: leg, heel, foot, toe. Its outline is in the
    y-z plane (z along the leg, the foot reaching out along +y), 0.18 thick along x; the game lays it on the water."""
    T = 0.18
    def arc(cy, cz, r, a0, a1, n=7):
        return [(cy + r * math.cos(a0 + (a1 - a0) * k / n), cz + r * math.sin(a0 + (a1 - a0) * k / n)) for k in range(n + 1)]
    outline = [(-0.5, -1.25), (0.5, -1.25), (0.5, -0.25)]
    outline += arc(0.65, -0.25, 0.15, math.pi, math.pi / 2, 3)            # the ankle's inside corner
    outline += [(1.2, -0.1)]
    outline += arc(1.2, 0.27, 0.37, -math.pi / 2, math.pi / 2, 8)          # the round toe
    outline += [(0.1, 0.64)]
    outline += arc(0.1, 0.09, 0.55, math.pi / 2, math.pi, 7)               # the heel
    outline += [(-0.5, -1.25)]
    outline = outline[:-1]
    # Centre it, a touch bigger
    cy, cz, k = 0.5, -0.3, 1.1
    pts = [((y - cy) * k, (z - cz) * k) for y, z in outline]
    bm = bmesh.new()
    vs = [bm.verts.new((-T / 2, y, z)) for y, z in pts]
    face = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[face])
    bmesh.ops.translate(bm, vec=(T, 0, 0), verts=[v for v in ext["geom"] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # Cut it where the paint changes: cuff, two stripes, the heel and the toe
    Z = lambda z: (z - cz) * k
    Y = lambda y: (y - cy) * k
    for z in (-1.0, -0.72, -0.58, -0.42, -0.28, 0.22):
        bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), plane_co=(0, 0, Z(z)), plane_no=(0, 0, 1))
    for y in (0.15, 1.05):
        bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), plane_co=(0, Y(y), 0), plane_no=(0, 1, 0))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    col = bm.loops.layers.float_color.new("Col")
    for f in bm.faces:
        c = f.calc_center_median()
        y, z = c.y / k + cy, c.z / k + cz
        paint = PAINT["sock"]
        if z < -1.0 or (y > 1.05) or (y < 0.15 and z > 0.22):
            paint = PAINT["sockToe"]          # ribbed cuff, toe and heel in mustard
        elif -0.72 < z < -0.58 or -0.42 < z < -0.28:
            paint = PAINT["sockStripe"]       # two cream stripes round the leg
        for l in f.loops:
            l[col] = lin(paint)
    W = Builder()
    W.add(bm)
    bm.free()
    W.finish(name)


# ---------------------------------------------------------------- caps, grates and the garden (facing -y: three's +z)
def facing_disc(W, r, y, hexcode, seg=32):
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=seg, radius=r)
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "X"), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, y, 0), verts=bm.verts)
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    W.add(bm, hexcode)
    bm.free()


def caps():
    R = LAYOUT["radius"]
    # The bath's waste pipe: a screw cap with a ridge
    W = Builder()
    facing_disc(W, R, 0, PAINT["plastic"])
    bm = ring_bm(R * 0.55, R * 0.7, 0.1, seg=32)
    W.add(bm, PAINT["plasticLip"]); bm.free()
    W.finish("cap_bath")
    # The washing machine: a porthole with laundry tumbling behind the glass
    W = Builder()
    facing_disc(W, R * 0.85, 0.35, PAINT["glass"])  # the drum behind the glass
    for (x, z, r, c) in ((-0.5, -0.4, 0.55, PAINT["laundryA"]), (0.45, -0.6, 0.5, PAINT["laundryB"]), (0.1, 0.5, 0.45, PAINT["laundryC"])):
        bm = dome_bm(r, seg=10)
        bmesh.ops.scale(bm, vec=(1, 0.3, 0.8), verts=bm.verts)
        bmesh.ops.translate(bm, vec=(x, 0.18, z), verts=bm.verts)
        W.add(bm, c); bm.free()
    bm = ring_bm(R * 0.82, R, 0.22, seg=40)
    W.add(bm, PAINT["chrome"]); bm.free()
    W.finish("cap_washer")
    # The kitchen sink's plughole from below: bright kitchen light through a chrome strainer
    W = Builder()
    facing_disc(W, R, 0, PAINT["sink"])
    bm = ring_bm(R * 0.86, R, 0.1, seg=40)
    W.add(bm, PAINT["chrome"]); bm.free()
    W.box(Vector((-R * 0.9, -0.08, -0.07)), Vector((R * 0.9, -0.02, 0.07)), PAINT["chrome"], bevel=0)
    W.box(Vector((-0.07, -0.08, -R * 0.9)), Vector((0.07, -0.02, R * 0.9)), PAINT["chrome"], bevel=0)
    bm = ring_bm(0.25, 0.38, 0.06, seg=20)
    bmesh.ops.translate(bm, vec=(0, -0.08, 0), verts=bm.verts)
    W.add(bm, PAINT["chromeDark"]); bm.free()
    W.finish("cap_kitchen")
    # The kitchen pipe's air vent: a round grate with slots
    W = Builder()
    facing_disc(W, 0.55, 0, PAINT["grateSlot"], seg=20)
    bm = ring_bm(0.47, 0.6, 0.06, seg=24)
    bmesh.ops.translate(bm, vec=(0, -0.02, 0), verts=bm.verts)
    W.add(bm, PAINT["grate"]); bm.free()
    for i in range(-2, 3):
        x = i * 0.2
        h = math.sqrt(max(0.0, 0.5 ** 2 - x * x))
        W.box(Vector((x - 0.05, -0.05, -h)), Vector((x + 0.05, 0.0, h)), PAINT["grate"], bevel=0)
    W.finish("vent")
    # The plughole's chrome flange round the top of the shaft (lying flat, axis z)
    W = Builder()
    bm = ring_bm(1.1, 1.55, 0.12, seg=40, axis="Z")
    W.add(bm, PAINT["chrome"]); bm.free()
    bm = ring_bm(1.05, 1.15, 0.4, seg=40, axis="Z")
    bmesh.ops.translate(bm, vec=(0, 0, -0.2), verts=bm.verts)
    W.add(bm, PAINT["chromeDark"]); bm.free()
    W.finish("flange")


def garden():
    """Round the outfall's daylight: grass and a few daisies leaning over the pipe's mouth (facing -y)."""
    R = LAYOUT["radius"]
    W = Builder()
    for i in range(46):
        a = rnd.uniform(0.15, math.pi - 0.15) if i < 34 else rnd.uniform(math.pi + 0.4, 2 * math.pi - 0.4)
        base = Vector((math.cos(a), 0, math.sin(a))) * R * 1.02
        inward = -base.normalized()
        length = rnd.uniform(0.35, 0.9) * (1.0 if i < 34 else 0.5)
        lean = Vector((rnd.uniform(-0.3, 0.3), 0, 0))
        tip = base + (inward + lean).normalized() * length
        side = Vector((-inward.z, 0, inward.x)) * rnd.uniform(0.05, 0.09)
        bm = bmesh.new()
        vs = [bm.verts.new(base - side), bm.verts.new(base + side), bm.verts.new(tip + Vector((0, -0.01, 0)))]
        f = bm.faces.new(vs)
        if f.normal.y > 0:
            f.normal_flip()
        W.add(bm, rnd.choice(PAINT["grass"]))
        bm.free()
    for a in (1.0, 1.9, 2.5):
        centre = Vector((math.cos(a), -0.03, math.sin(a))) * R * 0.86
        for k in range(7):
            pa = 2 * math.pi * k / 7
            W.box(centre + Vector((math.cos(pa) * 0.04 - 0.04, -0.01, math.sin(pa) * 0.04 - 0.04)),
                  centre + Vector((math.cos(pa) * 0.17 + 0.04, 0.0, math.sin(pa) * 0.17 + 0.04)), PAINT["petal"], bevel=0)
        W.box(centre + Vector((-0.06, -0.03, -0.06)), centre + Vector((0.06, -0.01, 0.06)), PAINT["flower"], bevel=0)
    W.finish("garden")


# ---------------------------------------------------------------- the lost things
def lost_things():
    # Dad's razor cap: a rounded blue cap with a slot
    W = Builder()
    bm = tube_bm([Vector((0, 0, z)) for z in (-0.25, -0.1, 0.15, 0.25)], [0.3, 0.32, 0.3, 0.2], [PAINT["razor"]] * 4, seg=18)
    W.add(bm); bm.free()
    W.box(Vector((-0.2, -0.33, 0.0)), Vector((0.2, -0.27, 0.06)), PAINT["razorDark"], bevel=0)
    W.finish("lost_razor", smooth=True)  # upright: Blender z is the game's up
    # A teaspoon, along x
    W = Builder()
    bm = tube_bm([Vector((x, 0, 0.02 * x)) for x in (-0.55, -0.3, 0.0, 0.2)], [0.05, 0.06, 0.05, 0.06], [PAINT["spoon"]] * 4, seg=8)
    W.add(bm); bm.free()
    bm = dome_bm(0.22, seg=12)
    bmesh.ops.scale(bm, vec=(1.4, 1.0, 0.35), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0.42, 0, 0.02), verts=bm.verts)
    W.add(bm, PAINT["spoon"]); bm.free()
    W.finish("lost_teaspoon", smooth=True)
    # Grandma's hair clip: a pink clip with a bow
    W = Builder()
    W.box(Vector((-0.38, -0.05, -0.07)), Vector((0.38, 0.05, 0.07)), PAINT["clip"], bevel=0.03)
    for s in (-1, 1):
        bm = dome_bm(0.17, seg=10)
        bmesh.ops.scale(bm, vec=(1.2, 0.5, 0.9), verts=bm.verts)
        bmesh.ops.translate(bm, vec=(0.17 * s, -0.08, 0), verts=bm.verts)
        W.add(bm, PAINT["clipBow"]); bm.free()
    bm = dome_bm(0.08, seg=8)
    bmesh.ops.translate(bm, vec=(0, -0.12, 0), verts=bm.verts)
    W.add(bm, PAINT["clip"]); bm.free()
    W.finish("lost_clip", smooth=True)
    # Pip's marble: glassy teal with a white swirl
    W = Builder()
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=0.28)
    col = bm.loops.layers.float_color.new("Col")
    for f in bm.faces:
        c = f.calc_center_median()
        swirl = math.sin(math.atan2(c.y, c.x) * 2 + c.z * 9)
        for l in f.loops:
            l[col] = lin(PAINT["marbleSwirl"] if swirl > 0.75 else PAINT["marble"])
    W.add(bm); bm.free()
    W.finish("lost_marble", smooth=True)


# ---------------------------------------------------------------- build and export
style.reset()
for wall in "NSEW":
    wall_piece(wall, WALL_TOP, f"wall_{wall}")
    wall_piece(wall, CUT_TOP, f"wall_{wall}_low")
mouth_collars()
ledge()
joints()
sock("sock")
caps()
garden()
lost_things()

bpy.context.scene["layout"] = layout_stamp(LAYOUT_TEXT)
# One plain material, so the exporter writes the vertex colours (the game uses its own materials)
paint = bpy.data.materials.new("paint")
for ob in bpy.context.scene.objects:
    if ob.type == "MESH":
        ob.data.materials.append(paint)
        ob.select_set(True)
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
    export_normals=True, export_texcoords=False, export_materials="EXPORT", export_extras=True, export_vertex_color="ACTIVE", export_active_vertex_color_when_no_material=True,
    export_all_vertex_colors=False,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
    export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_color_quantization=10,
)
for ob in sorted(bpy.context.scene.objects, key=lambda o: o.name):
    if ob.type == "MESH":
        print(f"{ob.name}: {len(ob.data.vertices)} verts, {len(ob.data.polygons)} faces")
print("->", OUT)
