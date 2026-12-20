"""Convert rendered PNG layers to WebP: blender -b -P to_webp.py -- <src> <dest>"""
import glob
import os
import sys

import bpy

src, dest = sys.argv[sys.argv.index("--") + 1:]
os.makedirs(dest, exist_ok=True)
# save_render follows the scene settings; "Standard" leaves the colours untouched.
scene = bpy.context.scene
scene.view_settings.view_transform = "Standard"
st = scene.render.image_settings
st.file_format, st.color_mode, st.quality = "WEBP", "RGBA", 86
for f in sorted(glob.glob(os.path.join(src, "*.png"))):
    img = bpy.data.images.load(os.path.abspath(f))
    img.alpha_mode = "STRAIGHT"
    out = os.path.abspath(os.path.join(dest, os.path.splitext(os.path.basename(f))[0] + ".webp"))
    img.save_render(out, scene=scene)
    print("KWIZ", os.path.basename(out), os.path.getsize(out) // 1024, "KB")
