"""Shared art style for the rubber-duck project.

Screen-space cel shading (2 bands + highlight blob + rim) for rounded objects,
flat colour + soft cast shadows for floors and walls. Import and call:
    style.reset(); mats = style.materials(PALETTE_DICT); ...; style.lights(); style.render_settings(...)
"""
import math, bpy

FORM = 0.15          # amount of real form shading on non-toon surfaces
SUN = 0.42           # brightness added where the sun reaches
AMBIENT = 0.66       # flat base brightness (shadow level)

def srgb_to_linear(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)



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




def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def materials(palette, toon=(), highlight=None):
    """Build materials. Names in `toon` get cel shading; `highlight` maps name -> 0..1."""
    TOON.update(toon)
    if highlight:
        HIGHLIGHT.update(highlight)
    return {k: flat_material(k, v) for k, v in palette.items()}


def lights(background="#F0E2CF"):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*srgb_to_linear(background), 1)
    bg.inputs["Strength"].default_value = 0.0
    bpy.ops.object.light_add(type="SUN")
    sun = bpy.context.object
    sun.rotation_euler = SUN_ROT
    sun.data.angle = math.radians(14)
    sun.data.energy = SUN * math.pi
    sun.data.color = (1.0, 0.97, 0.9)
    return sun


def render_settings(out, samples=32, width=1600, aspect=(16, 9)):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 0
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x = width
    scene.render.resolution_y = width * aspect[1] // aspect[0]
    scene.render.filepath = out
