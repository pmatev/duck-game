"""Rubber duck bathroom in a flat-shaded, Untitled-Goose-style look.

Trick: every material is a diffuse shader whose normal is bent almost straight up,
so surfaces get one flat colour regardless of their shape, but Cycles still traces
real geometry for soft cast shadows and contact darkening. FORM sets how much of
the true shape shading leaks through (0 = perfectly flat).

Usage: python duck_flat.py <output.png> [samples] [width]
"""
import sys, math, random, bpy

out = sys.argv[1] if len(sys.argv) > 1 else "duck_flat.png"
SAMPLES = int(sys.argv[2]) if len(sys.argv) > 2 else 32
WIDTH = int(sys.argv[3]) if len(sys.argv) > 3 else 1600
SHOT = sys.argv[4] if len(sys.argv) > 4 else "room"   # room | duck
FORM = 0.15          # 0..1, amount of real form shading
SUN = 0.42           # brightness added where the sun reaches
AMBIENT = 0.66       # flat base brightness (shadow level)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def srgb_to_linear(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


PALETTE = {
    "duck": "#F7CE4A", "beak": "#EE8A55", "eye": "#3B3734",
    "water": "#93D3DE", "bubble": "#FBFDFC",
    "tub": "#F6F2EA", "tub_in": "#E6E1D6", "feet": "#D99A7E",
    "grout": "#E9EEDF", "floor": "#BFD6B6", "floor2": "#ACC7A4",
    "wall": "#F0E2CF", "trim": "#DCA38B",
    "mat": "#EBA1A0", "soap": "#C8A9DE", "towel": "#86BDB0",
    "mirror": "#CFE7EC", "frame": "#E7B65B", "pot": "#D98B6A", "leaf": "#7DB07A",
    "sink": "#F6F2EA",
}


import mathutils
SUN_ELEV, SUN_AZ = math.radians(46), math.radians(-130)
SUN_ROT = mathutils.Euler((math.radians(90) - SUN_ELEV, 0, SUN_AZ))
TO_SUN = SUN_ROT.to_matrix() @ mathutils.Vector((0, 0, 1))


# Screen-space toon light: fixed relative to the camera (upper left, towards viewer).
# Cycles camera space: +X right, +Y up, -Z towards the viewer.
L_CAM = mathutils.Vector((-0.55, 0.65, -0.55)).normalized()
H_CAM = (L_CAM + mathutils.Vector((0, 0, -1))).normalized()
SHADOW_TINT = (0.80, 0.74, 0.90)     # shadows lean cool/purple, not grey
TOON = {"duck", "beak", "eye", "bubble", "tub", "tub_in", "feet", "sink", "pot", "leaf", "soap", "towel", "mirror", "frame"}
HIGHLIGHT = {"duck": 0.7, "beak": 0.5, "eye": 1.0, "bubble": 0.9, "tub": 0.5, "sink": 0.5,
             "pot": 0.45, "leaf": 0.45, "soap": 0.5, "feet": 0.4, "frame": 0.5}


def flat_material(name, hexcode):
    """Cel shading in screen space, plus soft cast shadows.

    toon colour = 2 hard bands (lit / hue-shifted shadow), a crisp highlight blob
    and a light rim on the shadow side, all from camera-space normals, so polygon
    shape never shows as a gradient. That colour is then lit flat: ambient emission
    (with gentle AO) + sun diffuse aimed straight at the sun (cast shadows only).
    """
    lin = srgb_to_linear(hexcode)
    col = (*lin, 1)
    shadow = (*(c * t for c, t in zip(lin, SHADOW_TINT)), 1)
    hl_amt = HIGHLIGHT.get(name, 0.0)
    high = (*(c + (1 - c) * hl_amt for c in lin), 1)
    rim = (*(c + (1 - c) * 0.25 for c in lin), 1)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new

    def maprange(src, lo, hi):
        r = N("ShaderNodeMapRange")
        r.interpolation_type = "SMOOTHSTEP"
        r.inputs["From Min"].default_value = lo
        r.inputs["From Max"].default_value = hi
        L(src, r.inputs["Value"])
        return r.outputs["Result"]

    def mixcol(fac, a, b):
        mx = N("ShaderNodeMix")
        mx.data_type = "RGBA"
        if isinstance(fac, float):
            mx.inputs["Factor"].default_value = fac
        else:
            L(fac, mx.inputs["Factor"])
        for idx, v in ((6, a), (7, b)):
            if isinstance(v, tuple):
                mx.inputs[idx].default_value = v
            else:
                L(v, mx.inputs[idx])
        return mx.outputs[2]

    def const_vec(v):
        c = N("ShaderNodeCombineXYZ")
        for i in range(3):
            c.inputs[i].default_value = v[i]
        return c.outputs[0]

    def dot(a, b):
        d = N("ShaderNodeVectorMath")
        d.operation = "DOT_PRODUCT"
        L(a, d.inputs[0]); L(b, d.inputs[1])
        return d.outputs["Value"]

    if name in TOON:
        geo = N("ShaderNodeNewGeometry")
        vt = N("ShaderNodeVectorTransform")
        vt.vector_type, vt.convert_from, vt.convert_to = "NORMAL", "WORLD", "CAMERA"
        L(geo.outputs["Normal"], vt.inputs["Vector"])
        ncam = vt.outputs["Vector"]
        ndl = dot(ncam, const_vec(L_CAM))
        lit = maprange(ndl, 0.16, 0.20)                 # hard terminator
        toon = mixcol(lit, shadow, col)
        if hl_amt:
            ndh = dot(ncam, const_vec(H_CAM))
            spec = maprange(ndh, 0.982, 0.986)           # crisp highlight blob
            toon = mixcol(spec, toon, high)
        lw = N("ShaderNodeLayerWeight")
        lw.inputs["Blend"].default_value = 0.5
        edge = maprange(lw.outputs["Facing"], 0.80, 0.83)
        inv = N("ShaderNodeMath"); inv.operation = "SUBTRACT"
        inv.inputs[0].default_value = 1.0
        L(lit, inv.inputs[1])
        rimmask = N("ShaderNodeMath"); rimmask.operation = "MULTIPLY"
        L(edge, rimmask.inputs[0]); L(inv.outputs[0], rimmask.inputs[1])
        toon = mixcol(rimmask.outputs[0], toon, rim)    # rim light on the shadow side
    else:
        toon = None

    # Flat lighting: ambient emission (soft AO) + sun visibility
    ao = N("ShaderNodeAmbientOcclusion")
    ao.inputs["Distance"].default_value = 0.8
    ao.samples = 8
    soft = N("ShaderNodeMapRange")
    soft.inputs["To Min"].default_value = 0.6
    L(ao.outputs["AO"], soft.inputs["Value"])
    base = toon if toon is not None else col
    tinted = mixcol(1.0, base, soft.outputs["Result"])
    tinted.node.blend_type = "MULTIPLY"
    emit = N("ShaderNodeEmission")
    emit.inputs["Strength"].default_value = AMBIENT
    L(tinted, emit.inputs["Color"])
    if toon is not None:
        # Cel-shaded objects: bands do all the shading; no soft self-shadowing.
        emit.inputs["Strength"].default_value = AMBIENT + SUN
        o = N("ShaderNodeOutputMaterial")
        L(emit.outputs[0], o.inputs["Surface"])
        m.diffuse_color = col
        return m
    diff = N("ShaderNodeBsdfDiffuse")
    if toon is not None:
        L(toon, diff.inputs["Color"])
    else:
        diff.inputs["Color"].default_value = col
    L(const_vec(TO_SUN), diff.inputs["Normal"])
    add = N("ShaderNodeAddShader")
    L(emit.outputs[0], add.inputs[0]); L(diff.outputs[0], add.inputs[1])
    o = N("ShaderNodeOutputMaterial")
    L(add.outputs[0], o.inputs["Surface"])
    m.diffuse_color = col
    return m


MATS = {k: flat_material(k, v) for k, v in PALETTE.items()}


def finish(o, mat, smooth=True):
    o.data.materials.append(MATS[mat])
    if smooth:
        bpy.ops.object.shade_smooth()
    return o


def sphere(loc, scale, mat, seg=48):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, location=loc)
    o = bpy.context.object
    o.scale = scale
    sub = o.modifiers.new("Smooth", "SUBSURF")
    sub.levels = sub.render_levels = 2
    return finish(o, mat)


def box(loc, scale, mat, bevel=0.06, segs=4):
    bpy.ops.mesh.primitive_cube_add(location=loc)
    o = bpy.context.object
    o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        b = o.modifiers.new("Bevel", "BEVEL")
        b.width = bevel
        b.segments = segs
    return finish(o, mat)


def cyl(loc, r, depth, mat, rot=(0, 0, 0), verts=48):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    return finish(bpy.context.object, mat)


def duck(x, y, z, rot=0.0, s=1.0):
    parts = [
        sphere((0, 0, 0.45), (1.0, 0.8, 0.6), "duck"),
        sphere((-0.85, 0, 0.75), (0.3, 0.25, 0.3), "duck"),
        sphere((0.55, 0, 1.25), (0.48, 0.48, 0.48), "duck"),
        sphere((1.02, 0, 1.17), (0.28, 0.2, 0.09), "beak"),
    ]
    for side in (-1, 1):
        parts.append(sphere((0.92, side * 0.2, 1.38), (0.06, 0.06, 0.08), "eye", 16))
    pivot = bpy.data.objects.new("Duck", None)
    scene.collection.objects.link(pivot)
    for p in parts:
        p.parent = pivot
    pivot.location, pivot.rotation_euler, pivot.scale = (x, y, z), (0, 0, rot), (s, s, s)
    return pivot


# --- Room ----------------------------------------------------------------
for i in range(-7, 7):
    for j in range(-7, 7):
        box((i + 0.5, j + 0.5, -0.05), (0.48, 0.48, 0.05), "floor" if (i + j) % 2 else "floor2", 0.03, 2)
box((0, 0, -0.12), (7, 7, 0.05), "grout", 0)
box((0, 6.6, 3), (7, 0.1, 3), "wall", 0)
box((-6.6, 0, 3), (0.1, 7, 3), "wall", 0)
box((0, 6.47, 0.35), (7, 0.04, 0.35), "trim", 0.02)
box((-6.47, 0, 0.35), (0.04, 7, 0.35), "trim", 0.02)

# --- Bath tub: rounded shell with a hollow ---------------------------------
tub = box((0, 4.6, 0.8), (3.0, 1.55, 0.8), "tub", 0.45, 6)
bpy.ops.object.modifier_apply(modifier="Bevel")
bpy.ops.mesh.primitive_cube_add(location=(0, 4.6, 1.55))
cutter = bpy.context.object
cutter.scale = (2.65, 1.2, 0.75)
bpy.ops.object.transform_apply(scale=True)
cb = cutter.modifiers.new("Bevel", "BEVEL")
cb.width, cb.segments = 0.4, 6
bpy.ops.object.modifier_apply(modifier="Bevel")
boo = tub.modifiers.new("Hollow", "BOOLEAN")
boo.operation, boo.object, boo.solver = "DIFFERENCE", cutter, "EXACT"
bpy.context.view_layer.objects.active = tub
bpy.ops.object.modifier_apply(modifier="Hollow")
bpy.data.objects.remove(cutter)
tub.data.materials.append(MATS["tub_in"])
box((0, 4.6, 1.3), (2.62, 1.17, 0.02), "water", 0.3, 4)          # water surface
for fx in (-2.4, 2.4):
    for fy in (3.4, 5.8):
        sphere((fx, fy, 0.1), (0.2, 0.2, 0.14), "feet", 16)

# Ducks and bubbles in the bath
duck(0.6, 4.4, 1.28, rot=math.radians(-40), s=0.5)
duck(-1.2, 4.9, 1.3, rot=math.radians(15), s=0.22)
random.seed(7)
for _ in range(16):
    r = random.uniform(0.07, 0.17)
    sphere((random.uniform(-2.3, 2.3), random.uniform(3.6, 5.6), 1.33), (r, r, r * 0.75), "bubble", 20)
box((-2.75, 4.6, 1.68), (0.22, 0.14, 0.08), "soap", 0.07)

# --- Props ------------------------------------------------------------------
box((0.3, 2.3, 0.03), (1.4, 0.75, 0.03), "mat", 0.02, 2)
box((-6.45, 0.8, 2.3), (0.12, 0.85, 1.0), "towel", 0.12)
cyl((-6.52, 0.8, 3.35), 0.05, 2.0, "frame", rot=(math.radians(90), 0, 0))
# Round mirror over the bath
cyl((0, 6.5, 4.0), 1.0, 0.08, "frame", rot=(math.radians(90), 0, 0), verts=64)
cyl((0, 6.44, 4.0), 0.85, 0.06, "mirror", rot=(math.radians(90), 0, 0), verts=64)
# Pedestal sink
cyl((-5.5, 4.4, 0.75), 0.22, 1.5, "sink")
s = sphere((-5.5, 4.4, 1.6), (0.75, 0.6, 0.25), "sink")
# Plant
cyl((3.9, 5.9, 0.45), 0.45, 0.9, "pot")
for a in range(7):
    ang = a * 2 * math.pi / 7
    leaf = sphere((3.9 + 0.35 * math.cos(ang), 5.9 + 0.35 * math.sin(ang), 1.35), (0.16, 0.16, 0.55), "leaf", 20)
    leaf.rotation_euler = (0.45 * math.sin(ang), -0.45 * math.cos(ang), 0)

# --- Camera: high three-quarter view, like Goose ---------------------------
bpy.ops.object.camera_add(location=(6.8, -5.6, 7.6))
cam = bpy.context.object
scene.camera = cam
target = bpy.data.objects.new("Target", None)
target.location = (-0.4, 3.1, 0.9)
scene.collection.objects.link(target)
cam.constraints.new("TRACK_TO").target = target
cam.data.lens = 38
if SHOT == "duck":   # close-up on the hero duck, same high angle
    cam.location = (3.2, 1.0, 3.4)
    target.location = (0.55, 4.35, 1.55)
    cam.data.lens = 60

# --- Lighting: soft sky + one soft sun ----------------------------------------
world = bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (*srgb_to_linear("#F0E2CF"), 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.0   # ambient lives in materials
bpy.ops.object.light_add(type="SUN")
sun = bpy.context.object
sun.rotation_euler = SUN_ROT
sun.data.angle = math.radians(14)                  # soft shadow edges
sun.data.energy = SUN * math.pi                    # normals face the sun, so lit = SUN brightness
sun.data.color = (1.0, 0.97, 0.9)

# --- Render ------------------------------------------------------------------
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 2
scene.cycles.diffuse_bounces = 0
scene.view_settings.view_transform = "Standard"
scene.render.resolution_x = WIDTH
scene.render.resolution_y = WIDTH * 9 // 16
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=out.rsplit(".", 1)[0] + ".blend")
print("RENDERED", out)
