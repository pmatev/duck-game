"""The pipes level's art (level 2): pipe joints, the caps on the pipes' ends, the plughole's flange and the
lost things. Exported as one glTF.

Usage (from the art/ folder):
    python scenes/pipes_art.py ../public/models/pipes.glb

Storybook scale (pipes 35 cm across, the duck 14 cm), 1 Blender unit = 10 cm. Everything is modelled at the
origin and placed by the game.

Colours live in vertex colours (linear), never textures: the game lights the static pieces by baking
its glowing-water lights into those colours (src/pipesLight.ts), and lights the moving ones (the
lost things) with its scene lights. Nothing here sets the lighting, only the paint.
Cosy, never dark or scary: cream plastic, brass rivets, chrome.
"""
import sys, os, math
import bpy, bmesh
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import style

OUT = sys.argv[1] if len(sys.argv) > 1 else "../public/models/pipes.glb"
R = 1.75  # the pipes' radius: PIPES.radius in src/pipesMap.ts

PAINT = {
    "iron": "#6F8090", "brass": "#E0B65C", "plastic": "#EFE8DA", "plasticLip": "#DCD3C2",
    "chrome": "#DCE4EA", "chromeDark": "#A9B6C0", "sink": "#FFF6D8",
    "razor": "#5B8FD6", "razorDark": "#3F6FB8", "spoon": "#D3DADF", "clip": "#E77FB0", "clipBow": "#F6A8CC",
}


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


# ---------------------------------------------------------------- pipe joints (instanced along the pipes by the game)
def joints():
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


# ---------------------------------------------------------------- caps (facing -y: three's +z)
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
    # The bath's waste pipe: a screw cap with a ridge
    W = Builder()
    facing_disc(W, R, 0, PAINT["plastic"])
    bm = ring_bm(R * 0.55, R * 0.7, 0.1, seg=32)
    W.add(bm, PAINT["plasticLip"]); bm.free()
    W.finish("cap_bath")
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
    # The plughole's chrome flange round the top of the shaft (lying flat, axis z)
    W = Builder()
    bm = ring_bm(1.1, 1.55, 0.12, seg=40, axis="Z")
    W.add(bm, PAINT["chrome"]); bm.free()
    bm = ring_bm(1.05, 1.15, 0.4, seg=40, axis="Z")
    bmesh.ops.translate(bm, vec=(0, 0, -0.2), verts=bm.verts)
    W.add(bm, PAINT["chromeDark"]); bm.free()
    W.finish("flange")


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
# ---------------------------------------------------------------- build and export
style.reset()
joints()
caps()
lost_things()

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
