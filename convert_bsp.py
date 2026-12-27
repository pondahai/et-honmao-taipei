"""
Convert Wolfenstein: ET / Quake 3 IBSP (v47) scenes (honmao & taipei)
into web-ready batched binary geometry + textures + lightmaps for Three.js.
"""
import os
import re
import json
import struct
import math
import glob
from collections import defaultdict
from PIL import Image, ImageDraw

WORKSPACE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT_DIR = os.path.abspath(os.path.dirname(__file__))
ASSETS_DIR = os.path.join(OUT_DIR, 'assets')
TEX_OUT_DIR = os.path.join(ASSETS_DIR, 'textures')
LM_OUT_DIR = os.path.join(ASSETS_DIR, 'lightmaps')
DATA_OUT_DIR = os.path.join(OUT_DIR, 'data')

# Quake 3 / ET surface flags
SURF_NODRAW = 0x80
SURF_SKY = 0x4
SURF_HINT = 0x100
SURF_SKIP = 0x200

SKIP_SHADER_KEYWORDS = (
    'common/caulk', 'common/nodraw', 'common/clip', 'common/weapclip',
    'common/playerclip', 'common/monsterclip', 'common/trigger',
    'common/origin', 'common/hint', 'common/skip', 'common/areaportal',
    'common/clusterportal', 'common/donotenter', 'common/botclip',
    'common/cushion', 'common/slick', 'common/full_clip', 'common/missileclip',
    'common/clipmissile', 'common/clipweap', 'common/ladder',
    'noshader', 'radiant/notex'
)

SCALE = 1.0 / 32.0  # 32 Quake units ~= 1 meter


def index_images():
    """Index all image files in the workspace by normalized relative texture/model path and basename."""
    exact = {}
    by_base = {}
    exts = {'.tga': 1, '.png': 2, '.jpg': 3, '.jpeg': 3, '.bmp': 4}

    for root, dirs, files in os.walk(WORKSPACE):
        # Skip our own web_viewer output directory
        if os.path.abspath(root).startswith(OUT_DIR):
            continue
        for fn in files:
            ext = os.path.splitext(fn)[1].lower()
            if ext not in exts:
                continue
            full = os.path.join(root, fn)
            norm = full.replace('\\', '/').lower()
            # Prefer non-backup folders
            priority = 0 if ('備份' not in norm and '複製' not in norm) else 10
            priority += exts[ext]

            for prefix in ('textures/', 'models/'):
                idx = norm.find(prefix)
                if idx != -1:
                    key = os.path.splitext(norm[idx:])[0]
                    if key not in exact or priority < exact[key][0]:
                        exact[key] = (priority, full)
                    break

            base = os.path.splitext(fn.lower())[0]
            if base not in by_base or priority < by_base[base][0]:
                by_base[base] = (priority, full)

    return {k: v[1] for k, v in exact.items()}, {k: v[1] for k, v in by_base.items()}


def index_models():
    """Index all .md3 and .ms3d model files in the workspace."""
    exact = {}
    by_base = {}
    exts = {'.md3': 1, '.ms3d': 2}
    for root, dirs, files in os.walk(WORKSPACE):
        if os.path.abspath(root).startswith(OUT_DIR):
            continue
        for fn in files:
            ext = os.path.splitext(fn)[1].lower()
            if ext not in exts:
                continue
            full = os.path.join(root, fn)
            norm = full.replace('\\', '/').lower()
            priority = (0 if ('備份' not in norm and '複製' not in norm) else 10) + exts[ext]
            idx = norm.find('models/')
            if idx != -1:
                key = os.path.splitext(norm[idx:])[0]
                if key not in exact or priority < exact[key][0]:
                    exact[key] = (priority, full)
            base = os.path.splitext(fn.lower())[0]
            if base not in by_base or priority < by_base[base][0]:
                by_base[base] = (priority, full)
    return {k: v[1] for k, v in exact.items()}, {k: v[1] for k, v in by_base.items()}


def parse_md3_file(path, shaders, exact_imgs, base_imgs):
    """Parse Quake 3 / RTCW .md3 (frame 0) into list of {texName, texUrl, props, verts, indices}."""
    with open(path, 'rb') as f:
        data = f.read()
    ident, ver = struct.unpack_from('<4si', data, 0)
    if ident != b'IDP3':
        return []
    nframes, ntags, nsurfs, nskins, off_f, off_t, off_s, off_e = struct.unpack_from('<8i', data, 76)
    out = []
    so = off_s
    for _ in range(nsurfs):
        sf, nsh, nv, nt, ot, osh, ost, ov, oe = struct.unpack_from('<9i', data, so + 72)
        sh_name = ''
        if nsh > 0:
            sh_name = data[so + osh:so + osh + 64].split(b'\x00', 1)[0].decode('latin1').strip()
        sh_key = os.path.splitext(sh_name.replace('\\', '/').lower())[0]
        _, img_path, props = resolve_texture(sh_key, 0, shaders, exact_imgs, base_imgs)
        tex_url = None
        if img_path:
            tex_url, has_alpha = export_image(img_path, 'md3_' + (sh_key or os.path.basename(path)), is_lightmap=False)
            if has_alpha and not props.get('transparent'):
                props['alphaTest'] = True

        # UVs
        uvs = [struct.unpack_from('<2f', data, so + ost + i * 8) for i in range(nv)]
        # Vertices (frame 0)
        verts = []
        for i in range(nv):
            vx, vy, vz, z_byte, a_byte = struct.unpack_from('<3h2B', data, so + ov + i * 8)
            px, py, pz = vx / 64.0, vy / 64.0, vz / 64.0
            cx, cy, cz = convert_q3_pos(px, py, pz)
            lat = z_byte * (2.0 * math.pi / 255.0)
            lng = a_byte * (2.0 * math.pi / 255.0)
            nx = math.cos(lat) * math.sin(lng)
            ny = math.sin(lat) * math.sin(lng)
            nz = math.cos(lng)
            cnx, cny, cnz = convert_q3_norm(nx, ny, nz)
            u, v = uvs[i]
            verts.append((cx, cy, cz, u, 1.0 - v, 0.0, 0.0, cnx, cny, cnz, 1.0, 1.0, 1.0))

        # Triangles (Q3 CW -> Three.js CCW)
        indices = []
        for i in range(nt):
            i0, i1, i2 = struct.unpack_from('<3i', data, so + ot + i * 12)
            indices.extend([i0, i2, i1])

        out.append({
            'texName': sh_name,
            'texUrl': tex_url,
            'props': props,
            'verts': verts,
            'indices': indices,
        })
        so += oe
    return out


def parse_ms3d_file(path, fallback_tex_base, shaders, exact_imgs, base_imgs):
    """Parse MilkShape 3D .ms3d into list of {texName, texUrl, props, verts, indices}."""
    with open(path, 'rb') as f:
        d = f.read()
    if d[:10] != b'MS3D000000':
        return []
    nverts = struct.unpack_from('<H', d, 14)[0]
    off = 16
    raw_verts = []
    for _ in range(nverts):
        _, x, y, z, _, _ = struct.unpack_from('<B3fbB', d, off)
        raw_verts.append((x * SCALE, y * SCALE, z * SCALE))
        off += 15

    ntris = struct.unpack_from('<H', d, off)[0]
    off += 2
    verts = []
    indices = []
    for _ in range(ntris):
        _, v0, v1, v2 = struct.unpack_from('<4H', d, off)
        n0 = struct.unpack_from('<3f', d, off + 8)
        n1 = struct.unpack_from('<3f', d, off + 20)
        n2 = struct.unpack_from('<3f', d, off + 32)
        s0, s1, s2 = struct.unpack_from('<3f', d, off + 44)
        t0, t1, t2 = struct.unpack_from('<3f', d, off + 56)
        off += 70

        base = len(verts)
        for vi, nn, su, tv in ((v0, n0, s0, t0), (v1, n1, s1, t1), (v2, n2, s2, t2)):
            px, py, pz = raw_verts[vi]
            nl = math.sqrt(nn[0]*nn[0] + nn[1]*nn[1] + nn[2]*nn[2]) or 1.0
            verts.append((px, py, pz, su, 1.0 - tv, 0.0, 0.0, nn[0]/nl, nn[1]/nl, nn[2]/nl, 1.0, 1.0, 1.0))
        indices.extend([base, base + 1, base + 2])

    img_path = base_imgs.get(fallback_tex_base.lower())
    tex_url = None
    if img_path:
        tex_url, _ = export_image(img_path, 'ms3d_' + fallback_tex_base, is_lightmap=False)

    return [{
        'texName': fallback_tex_base,
        'texUrl': tex_url,
        'props': {'doubleSided': True},
        'verts': verts,
        'indices': indices,
    }]


def parse_shaders():
    """Parse all .shader files in the workspace to extract diffuse map, alpha/blend, sky, and nodraw info."""
    shaders = {}
    shader_files = glob.glob(os.path.join(WORKSPACE, '**', '*.shader'), recursive=True)

    for sf in shader_files:
        if os.path.abspath(sf).startswith(OUT_DIR):
            continue
        try:
            with open(sf, 'r', encoding='latin1', errors='ignore') as f:
                text = f.read()
        except Exception:
            continue

        # Strip // comments
        text = re.sub(r'//[^\n]*', '', text)
        # Tokenize by braces
        i = 0
        n = len(text)
        while i < n:
            # Skip whitespace
            while i < n and text[i].isspace():
                i += 1
            if i >= n:
                break
            # Read shader name
            start = i
            while i < n and not text[i].isspace() and text[i] != '{':
                i += 1
            name = text[start:i].strip().lower()
            while i < n and text[i] != '{':
                i += 1
            if i >= n:
                break
            # Match balanced braces
            depth = 0
            body_start = i
            while i < n:
                if text[i] == '{':
                    depth += 1
                elif text[i] == '}':
                    depth -= 1
                    if depth == 0:
                        i += 1
                        break
                i += 1
            body = text[body_start:i]
            if not name:
                continue

            info = {
                'map': None,
                'alpha_test': False,
                'transparent': False,
                'double_sided': False,
                'sky': False,
                'nodraw': False,
            }
            low_body = body.lower()
            if 'surfaceparm sky' in low_body or 'skyparms' in low_body:
                info['sky'] = True
            if 'surfaceparm nodraw' in low_body:
                info['nodraw'] = True
            if 'cull none' in low_body or 'cull disable' in low_body or 'cull twosided' in low_body:
                info['double_sided'] = True
            if 'alphafunc' in low_body:
                info['alpha_test'] = True
            # Only treat as translucent if it's genuinely glass/water/sfx (not multi-pass solid walls/floors)
            if ('blendfunc blend' in low_body or 'blendfunc gl_src_alpha' in low_body) and not info['alpha_test']:
                if any(w in name for w in ('glass', 'water', 'flame', 'sfx/', 'window_m03')):
                    info['transparent'] = True

            # Find first real texture map (not $lightmap, not $whiteimage)
            # Also check qer_editorimage as fallback
            maps = re.findall(r'\b(?:clampmap|map|animmap\s+\S+)\s+([^\s{}]+)', body, flags=re.IGNORECASE)
            chosen = None
            for m in maps:
                ml = m.strip().lower()
                if ml.startswith('$') or ml in ('*white', 'none'):
                    continue
                chosen = os.path.splitext(ml)[0]
                break
            if not chosen:
                ed = re.search(r'\bqer_editorimage\s+([^\s{}]+)', body, flags=re.IGNORECASE)
                if ed:
                    chosen = os.path.splitext(ed.group(1).strip().lower())[0]

            info['map'] = chosen
            if name not in shaders or (shaders[name]['map'] is None and chosen is not None):
                shaders[name] = info

    return shaders


def resolve_texture(tex_name, flags, shaders, exact_imgs, base_imgs):
    """Resolve a BSP texture entry to (action, image_path, props)."""
    low = tex_name.lower().strip()
    if (flags & (SURF_NODRAW | SURF_HINT | SURF_SKIP)):
        return 'skip', None, {}
    if (flags & SURF_SKY) or 'skies/' in low or '/sky' in low:
        return 'sky', None, {}
    for kw in SKIP_SHADER_KEYWORDS:
        if kw in low:
            return 'skip', None, {}

    sh = shaders.get(low, {})
    if sh.get('sky'):
        return 'sky', None, {}
    if sh.get('nodraw'):
        return 'skip', None, {}

    props = {
        'alphaTest': bool(sh.get('alpha_test', False)),
        'transparent': bool(sh.get('transparent', False)),
        'doubleSided': bool(sh.get('double_sided', False)),
    }

    # Try exact match on texture name
    img_path = exact_imgs.get(low)
    # Try shader's map target
    if not img_path and sh.get('map'):
        img_path = exact_imgs.get(sh['map'])
        if not img_path:
            b = os.path.basename(sh['map'])
            img_path = base_imgs.get(b)

    # Try basename fallback (e.g. textures/test004/redbrick -> redbrick)
    if not img_path:
        base = os.path.basename(low)
        img_path = base_imgs.get(base)
        # Try stripping common suffixes like _phong, _wet, ns, a, b
        if not img_path:
            for suf in ('_phong', '_wet', '_fb', 'ns', '_dm', '_usata', '_usat'):
                if base.endswith(suf):
                    cand = base[:-len(suf)]
                    if cand in base_imgs:
                        img_path = base_imgs[cand]
                        break

    # Detect genuine alpha-cutout textures (foliage, fences, bars, grates)
    if any(w in low for w in ('textures/alpha/', 'leaves', 'leaf', 'foliage', 'vine', 'fence', 'wire', 'grate', 'barb', 'bars_')):
        props['alphaTest'] = True
        props['doubleSided'] = True

    # Detect genuine glass / flame transparency
    if any(w in low for w in ('glass', 'flame', 'water')) and not props['alphaTest']:
        props['transparent'] = True

    return 'render', img_path, props


# Photo mappings from workspace `照片/` for missing taipei/test013 textures
PHOTO_FALLBACKS = {
    'textures/test013/nisu': '照片/山門面檐泥塑.jpg',
    'textures/test013/ballast': '照片/道渣.jpg',
    'textures/test013/lonbi': '照片/龍.jpg',
    'textures/test013/lonto': '照片/龍2.jpg',
    'textures/awf/awf_w_m12': '照片/磁磚1.jpg',
    'textures/props/track_m02': '照片/rail08.jpg',
}


def generate_synthetic_texture(tex_name):
    """Generate authentic Taiwanese temple / light textures for missing assets not in backup."""
    low = tex_name.lower().strip()
    os.makedirs(TEX_OUT_DIR, exist_ok=True)
    safe = 'synth_' + re.sub(r'[^a-zA-Z0-9_\-]', '_', low)
    fn = safe + '.jpg'
    dst = os.path.join(TEX_OUT_DIR, fn)
    rel = f'assets/textures/{fn}'

    if low == 'textures/test013/butonpaint01':
        # Traditional Taiwanese temple glazed amber-red roof tiles (琉璃筒瓦)
        im = Image.new('RGB', (256, 256), (142, 54, 28))
        dr = ImageDraw.Draw(im)
        for x in range(0, 256, 32):
            for dx in range(32):
                # Cylindrical tile shading
                t = math.sin((dx / 31.0) * math.pi)
                r = int(105 + 88 * t)
                g = int(42 + 44 * t)
                b = int(20 + 22 * t)
                dr.line([(x + dx, 0), (x + dx, 256)], fill=(r, g, b))
            dr.line([(x, 0), (x, 256)], fill=(58, 22, 12), width=2)
        for y in range(0, 256, 42):
            dr.line([(0, y), (256, y)], fill=(72, 28, 14), width=2)
            dr.line([(0, y + 2), (256, y + 2)], fill=(198, 108, 52), width=1)
        im.save(dst, 'JPEG', quality=90)
        return rel

    if low == 'textures/test013/butonpaint02':
        # Temple eaves painted beams (傳統廟宇紅綠金彩繪)
        im = Image.new('RGB', (256, 256), (138, 26, 24))
        dr = ImageDraw.Draw(im)
        dr.rectangle([0, 0, 256, 44], fill=(22, 92, 68))
        dr.rectangle([0, 44, 256, 54], fill=(212, 168, 56))
        dr.rectangle([0, 54, 256, 202], fill=(148, 28, 26))
        dr.rectangle([0, 202, 256, 212], fill=(212, 168, 56))
        dr.rectangle([0, 212, 256, 256], fill=(28, 72, 118))
        for x in range(16, 256, 64):
            dr.ellipse([x, 82, x + 36, 174], outline=(230, 186, 68), width=3)
            dr.ellipse([x + 8, 98, x + 28, 158], fill=(34, 116, 82), outline=(240, 205, 92), width=2)
        im.save(dst, 'JPEG', quality=90)
        return rel

    if low == 'textures/test013/lonlin':
        # Overlapping golden-jade dragon scales (龍鱗)
        im = Image.new('RGB', (256, 256), (48, 92, 54))
        dr = ImageDraw.Draw(im)
        step = 32
        for row, y in enumerate(range(-16, 272, 24)):
            ox = (row % 2) * (step // 2)
            for x in range(-step, 288, step):
                dr.ellipse([x + ox, y, x + ox + step, y + 32], fill=(176, 138, 46), outline=(56, 44, 16), width=2)
                dr.ellipse([x + ox + 5, y + 5, x + ox + step - 5, y + 25], fill=(64, 124, 72))
        im.save(dst, 'JPEG', quality=90)
        return rel

    if low == 'textures/test013/lonjwaball':
        # Glowing golden-red dragon pearl (火珠)
        im = Image.new('RGB', (128, 128), (195, 62, 24))
        dr = ImageDraw.Draw(im)
        for r in range(60, 0, -2):
            t = 1.0 - r / 60.0
            col = (int(190 + 65 * t), int(58 + 185 * t), int(20 + 90 * t))
            dr.ellipse([64 - r, 64 - r, 64 + r, 64 + r], fill=col)
        im.save(dst, 'JPEG', quality=90)
        return rel

    if low == 'textures/test013/dego1':
        # Warm traditional temple stone/terracotta masonry (廟宇石磚/屋脊飾)
        im = Image.new('RGB', (256, 256), (156, 132, 108))
        dr = ImageDraw.Draw(im)
        for row, y in enumerate(range(0, 256, 32)):
            ox = (row % 2) * 32
            for x in range(-32, 256, 64):
                shade = ((x * 7 + y * 13) % 24) - 12
                col = (158 + shade, 132 + shade, 106 + shade)
                dr.rectangle([x + ox + 1, y + 1, x + ox + 62, y + 30], fill=col, outline=(102, 86, 72))
        im.save(dst, 'JPEG', quality=90)
        return rel

    if low.startswith('textures/lights/'):
        # Warm glowing temple / station light fixture
        im = Image.new('RGB', (128, 128), (255, 232, 178))
        dr = ImageDraw.Draw(im)
        dr.rectangle([0, 0, 127, 127], outline=(92, 68, 42), width=6)
        dr.rectangle([10, 10, 117, 117], fill=(255, 244, 210), outline=(218, 168, 86), width=3)
        im.save(dst, 'JPEG', quality=90)
        return rel

    return None


def export_image(src_path, out_name, is_lightmap=False, allow_alpha=False):
    """Convert TGA/JPG/PNG/BMP to web-friendly PNG (only if allow_alpha and image has alpha) or RGB JPG."""
    target_dir = LM_OUT_DIR if is_lightmap else TEX_OUT_DIR
    os.makedirs(target_dir, exist_ok=True)
    safe = re.sub(r'[^a-zA-Z0-9_\-]', '_', out_name)

    try:
        with Image.open(src_path) as im:
            has_alpha = False
            if allow_alpha and not is_lightmap and im.mode in ('RGBA', 'LA', 'PA'):
                alpha = im.getchannel('A')
                lo, hi = alpha.getextrema()
                if lo < 250:
                    has_alpha = True

            # Resize very large textures to max 512px for fast web loading
            if not is_lightmap and max(im.size) > 512:
                im.thumbnail((512, 512), Image.Resampling.LANCZOS)

            if has_alpha:
                fn = safe + '.png'
                dst = os.path.join(target_dir, fn)
                if not os.path.exists(dst):
                    im.convert('RGBA').save(dst, 'PNG', optimize=True)
                rel = f"assets/{'lightmaps' if is_lightmap else 'textures'}/{fn}"
                return rel, True
            else:
                fn = safe + '.jpg'
                dst = os.path.join(target_dir, fn)
                if not os.path.exists(dst):
                    im.convert('RGB').save(dst, 'JPEG', quality=85 if not is_lightmap else 92)
                rel = f"assets/{'lightmaps' if is_lightmap else 'textures'}/{fn}"
                return rel, False
    except Exception as e:
        print(f"  [WARN] Failed to convert image {src_path}: {e}")
        return None, False


def eval_bezier_quad(p0, p1, p2, t):
    u = 1.0 - t
    return u * u * p0 + 2.0 * u * t * p1 + t * t * p2


def tessellate_patch(ctrl_verts, width, height, level=4):
    """Tessellate a Quake 3 quadratic Bezier patch into triangles."""
    # ctrl_verts: list of dicts/tuples (pos3, uv2, lmuv2, norm3, col3)
    out_verts = []
    out_indices = []

    num_patches_x = (width - 1) // 2
    num_patches_y = (height - 1) // 2

    for py in range(num_patches_y):
        for px in range(num_patches_x):
            # Extract 3x3 control points
            cp = []
            for r in range(3):
                row = []
                for c in range(3):
                    idx = (py * 2 + r) * width + (px * 2 + c)
                    row.append(ctrl_verts[idx])
                cp.append(row)

            base_v = len(out_verts)
            steps = level + 1
            for iy in range(steps):
                v = iy / level
                # Interpolate columns along v
                col_pts = []
                for c in range(3):
                    a, b, d = cp[0][c], cp[1][c], cp[2][c]
                    interp = tuple(eval_bezier_quad(a[k], b[k], d[k], v) for k in range(len(a)))
                    col_pts.append(interp)
                for ix in range(steps):
                    u = ix / level
                    pt = tuple(eval_bezier_quad(col_pts[0][k], col_pts[1][k], col_pts[2][k], u) for k in range(len(col_pts[0])))
                    out_verts.append(pt)

            for iy in range(level):
                for ix in range(level):
                    i0 = base_v + iy * steps + ix
                    i1 = i0 + 1
                    i2 = i0 + steps
                    i3 = i2 + 1
                    # Q3 patch winding -> Three.js CCW
                    out_indices.extend([i0, i1, i2, i1, i3, i2])

    return out_verts, out_indices


def convert_q3_pos(x, y, z):
    return (x * SCALE, z * SCALE, -y * SCALE)


def convert_q3_norm(x, y, z):
    l = math.sqrt(x * x + y * y + z * z)
    if l < 1e-6:
        return (0.0, 1.0, 0.0)
    return (x / l, z / l, -y / l)


def convert_bsp(scene_id, bsp_rel_path, lm_dir_rel, label, description, shaders, exact_imgs, base_imgs, exact_models, base_models):
    bsp_path = os.path.join(WORKSPACE, bsp_rel_path)
    print(f"\n=== Converting {scene_id} ({bsp_rel_path}) ===")
    with open(bsp_path, 'rb') as f:
        data = f.read()

    magic, version = struct.unpack_from('<4sI', data, 0)
    assert magic == b'IBSP' and version == 47, f"Unsupported BSP: {magic} v{version}"
    lumps = [struct.unpack_from('<II', data, 8 + i * 8) for i in range(17)]

    # 0: Entities -> parse spawns and interactive entities
    eoff, elen = lumps[0]
    ent_text = data[eoff:eoff + elen].decode('latin1', errors='ignore')
    spawns = []
    raw_entities = []
    for m in re.finditer(r'\{([^}]*)\}', ent_text):
        blk = m.group(1)
        kv = dict(re.findall(r'"([^"]+)"\s+"([^"]+)"', blk))
        cls = kv.get('classname', '')
        if not cls or cls == 'worldspawn':
            continue
        raw_entities.append(kv)
        if cls in ('info_player_deathmatch', 'info_player_start', 'team_CTF_redspawn', 'team_CTF_bluespawn', 'info_player_intermission'):
            if 'origin' in kv:
                parts = [float(v) for v in kv['origin'].split()[:3]]
                if len(parts) == 3:
                    pos = convert_q3_pos(*parts)
                    angle = float(kv.get('angle', '0'))
                    spawns.append({
                        'classname': cls,
                        'pos': [round(pos[0], 2), round(pos[1] + 1.5, 2), round(pos[2], 2)],
                        'q3Pos': [round(parts[0], 2), round(parts[1], 2), round(parts[2], 2)],
                        'q3Angle': round(angle, 2),
                        'yaw': round(math.radians(angle - 90.0), 4)
                    })

    # 1: Textures
    toff, tlen = lumps[1]
    ntex = tlen // 72
    tex_infos = []
    tex_flags_list = []
    tex_contents_list = []
    matched_tex = 0
    for i in range(ntex):
        name = data[toff + i * 72:toff + i * 72 + 64].split(b'\x00', 1)[0].decode('latin1')
        flags, contents = struct.unpack_from('<II', data, toff + i * 72 + 64)
        tex_flags_list.append(flags)
        tex_contents_list.append(contents)
        action, img_path, props = resolve_texture(name, flags, shaders, exact_imgs, base_imgs)
        url = None
        has_alpha = False
        if action == 'render':
            if not img_path and name.lower() in PHOTO_FALLBACKS:
                cand = os.path.join(WORKSPACE, PHOTO_FALLBACKS[name.lower()])
                if os.path.isfile(cand):
                    img_path = cand
            if img_path:
                matched_tex += 1
                want_alpha = bool(props.get('alphaTest') or props.get('transparent'))
                url, _ = export_image(img_path, name, is_lightmap=False, allow_alpha=want_alpha)
            else:
                url = generate_synthetic_texture(name)
                if url:
                    matched_tex += 1
        tex_infos.append({
            'name': name,
            'action': action,
            'url': url,
            'props': props,
        })
    print(f"  Textures: {ntex} total, {matched_tex} matched to images")

    # 10: Vertices (44 bytes each: pos 3f, uv 2f, lmuv 2f, norm 3f, rgba 4B)
    voff, vlen = lumps[10]
    nverts = vlen // 44
    verts = []
    for i in range(nverts):
        px, py, pz, u, v, lu, lv, nx, ny, nz, r, g, b, a = struct.unpack_from('<10f4B', data, voff + i * 44)
        cx, cy, cz = convert_q3_pos(px, py, pz)
        cnx, cny, cnz = convert_q3_norm(nx, ny, nz)
        # Flip V for Three.js (Texture.flipY = true by default, or keep 1-v)
        verts.append((cx, cy, cz, u, 1.0 - v, lu, 1.0 - lv, cnx, cny, cnz, r / 255.0, g / 255.0, b / 255.0))

    # 11: MeshVerts (4-byte int)
    moff, mlen = lumps[11]
    nmeshverts = mlen // 4
    meshverts = struct.unpack_from(f'<{nmeshverts}i', data, moff)

    # External lightmaps
    lm_urls = {}
    if lm_dir_rel:
        lm_dir = os.path.join(WORKSPACE, lm_dir_rel)
        if os.path.isdir(lm_dir):
            for fn in sorted(os.listdir(lm_dir)):
                m = re.match(r'^lm_(\d+)\.tga$', fn.lower())
                if m:
                    idx = int(m.group(1))
                    rel_url, _ = export_image(os.path.join(lm_dir, fn), f"{scene_id}_lm_{idx:04d}", is_lightmap=True)
                    if rel_url:
                        lm_urls[idx] = rel_url
    print(f"  External lightmaps exported: {len(lm_urls)}")

    # 7: Models (40 bytes each: mins 3f, maxs 3f, firstFace i, numFaces i, firstBrush i, numBrushes i)
    mod_off, mod_len = lumps[7]
    n_models = mod_len // 40
    bsp_models = []
    for mi in range(n_models):
        mvals = struct.unpack_from('<6f4i', data, mod_off + mi * 40)
        bsp_models.append({
            'index': mi,
            'minsQ3': [round(mvals[0], 2), round(mvals[1], 2), round(mvals[2], 2)],
            'maxsQ3': [round(mvals[3], 2), round(mvals[4], 2), round(mvals[5], 2)],
            'firstFace': mvals[6],
            'numFaces': mvals[7],
            'firstBrush': mvals[8],
            'numBrushes': mvals[9],
        })

    # 13: Faces (104 bytes each)
    foff, flen = lumps[13]
    nfaces = flen // 104

    def build_model_batches(first_face, num_faces, update_world_bounds=False):
        local_batches = defaultdict(lambda: {'verts': [], 'indices': []})
        r_faces = 0
        s_faces = 0
        for fi in range(first_face, first_face + num_faces):
            (tex_idx, effect, ftype, first_vert, num_verts,
             first_mv, num_mvs, lm_idx, lm_x, lm_y, lm_w, lm_h) = struct.unpack_from('<12i', data, foff + fi * 104)
            patch_w, patch_h = struct.unpack_from('<2i', data, foff + fi * 104 + 96)

            if tex_idx < 0 or tex_idx >= ntex:
                s_faces += 1
                continue
            tinfo = tex_infos[tex_idx]
            if tinfo['action'] != 'render':
                s_faces += 1
                continue

            eff_lm = lm_idx if lm_idx in lm_urls else -1
            batch = local_batches[(tex_idx, eff_lm)]

            if ftype in (1, 3):  # Polygon or Mesh
                if num_verts <= 0 or num_mvs <= 0:
                    continue
                base = len(batch['verts'])
                for vi in range(first_vert, first_vert + num_verts):
                    vt = verts[vi]
                    batch['verts'].append(vt)
                    if update_world_bounds:
                        for k in range(3):
                            if vt[k] < min_pt[k]: min_pt[k] = vt[k]
                            if vt[k] > max_pt[k]: max_pt[k] = vt[k]
                for mvi in range(0, num_mvs - 2, 3):
                    i0 = base + meshverts[first_mv + mvi]
                    i1 = base + meshverts[first_mv + mvi + 1]
                    i2 = base + meshverts[first_mv + mvi + 2]
                    batch['indices'].extend([i0, i2, i1])
                r_faces += 1

            elif ftype == 2:  # Bezier patch
                if patch_w < 3 or patch_h < 3 or num_verts != patch_w * patch_h:
                    continue
                ctrl = verts[first_vert:first_vert + num_verts]
                pverts, pinds = tessellate_patch(ctrl, patch_w, patch_h, level=4)
                base = len(batch['verts'])
                for vt in pverts:
                    batch['verts'].append(vt)
                    if update_world_bounds:
                        for k in range(3):
                            if vt[k] < min_pt[k]: min_pt[k] = vt[k]
                            if vt[k] > max_pt[k]: max_pt[k] = vt[k]
                for idx in pinds:
                    batch['indices'].append(base + idx)
                r_faces += 1
        return local_batches, r_faces, s_faces

    min_pt = [1e9, 1e9, 1e9]
    max_pt = [-1e9, -1e9, -1e9]
    world_model = bsp_models[0]
    batches, rendered_faces, skipped_faces = build_model_batches(
        world_model['firstFace'], world_model['numFaces'], update_world_bounds=True
    )

    print(f"  World faces: {rendered_faces} rendered, {skipped_faces} skipped, {len(batches)} draw batches, {n_models - 1} submodels")

    # Pack into a single binary buffer per scene
    os.makedirs(DATA_OUT_DIR, exist_ok=True)
    bin_chunks = []
    byte_offset = 0
    total_verts = 0
    total_tris = 0

    def pack_batches(batch_dict):
        nonlocal byte_offset, total_verts, total_tris
        entries = []
        for (tex_idx, eff_lm), b in batch_dict.items():
            bverts = b['verts']
            binds = b['indices']
            nv = len(bverts)
            ni = len(binds)
            if nv == 0 or ni == 0:
                continue

            pos_buf = bytearray(nv * 12)
            norm_buf = bytearray(nv * 12)
            uv_buf = bytearray(nv * 8)
            lmuv_buf = bytearray(nv * 8)

            for idx, vt in enumerate(bverts):
                struct.pack_into('<3f', pos_buf, idx * 12, vt[0], vt[1], vt[2])
                struct.pack_into('<3f', norm_buf, idx * 12, vt[7], vt[8], vt[9])
                struct.pack_into('<2f', uv_buf, idx * 8, vt[3], vt[4])
                struct.pack_into('<2f', lmuv_buf, idx * 8, vt[5], vt[6])

            idx_buf = struct.pack(f'<{ni}I', *binds)

            entry = {
                'texName': tex_infos[tex_idx]['name'],
                'texUrl': tex_infos[tex_idx]['url'],
                'lmUrl': lm_urls.get(eff_lm),
                'props': tex_infos[tex_idx]['props'],
                'numVerts': nv,
                'numIndices': ni,
                'posOffset': byte_offset,
                'normOffset': byte_offset + len(pos_buf),
                'uvOffset': byte_offset + len(pos_buf) + len(norm_buf),
                'lmuvOffset': byte_offset + len(pos_buf) + len(norm_buf) + len(uv_buf),
                'idxOffset': byte_offset + len(pos_buf) + len(norm_buf) + len(uv_buf) + len(lmuv_buf),
            }
            for chunk in (pos_buf, norm_buf, uv_buf, lmuv_buf, idx_buf):
                bin_chunks.append(chunk)
                byte_offset += len(chunk)

            entries.append(entry)
            total_verts += nv
            total_tris += ni // 3
        return entries

    manifest_batches = pack_batches(batches)

    # Pack submodels (*1 .. *N)
    submodels_meta = {}
    for mi in range(1, n_models):
        sm = bsp_models[mi]
        sm_batches = {}
        if sm['numFaces'] > 0:
            sm_batches, _, _ = build_model_batches(sm['firstFace'], sm['numFaces'], update_world_bounds=False)
        submodels_meta[f'*{mi}'] = {
            'minsQ3': sm['minsQ3'],
            'maxsQ3': sm['maxsQ3'],
            'batches': pack_batches(sm_batches) if sm_batches else [],
        }

    # Build clean interactive & gamemodel entities list
    interactive_classes = {
        'func_door_rotating', 'func_explosive', 'trigger_multiple',
        'trigger_heal', 'trigger_ammo', 'trigger_flagonly_multiple',
        'team_CTF_blueflag', 'team_CTF_redflag',
        'misc_cabinet_health', 'misc_cabinet_supply', 'target_smoke',
        'misc_gamemodel',
    }
    interactive_entities = []
    referenced_models = set()
    for kv in raw_entities:
        cls = kv.get('classname', '')
        if cls not in interactive_classes:
            continue
        ent = {'classname': cls}
        if 'model' in kv:
            mval = kv['model'].lstrip('/')
            ent['model'] = mval
            if not mval.startswith('*'):
                referenced_models.add(mval)
        if 'origin' in kv:
            pts = [float(v) for v in kv['origin'].split()[:3]]
            if len(pts) == 3:
                ent['q3Origin'] = [round(pts[0], 2), round(pts[1], 2), round(pts[2], 2)]
                p3 = convert_q3_pos(*pts)
                ent['pos'] = [round(p3[0], 3), round(p3[1], 3), round(p3[2], 3)]
        for k in ('target', 'targetname', 'team', 'scriptname', 'angle', 'angles', 'speed', 'type',
                  'spawnflags', 'healtotal', 'ammototal', 'start_size', 'end_size', 'delay',
                  'modelscale', 'modelscale_vec'):
            if k in kv:
                ent[k] = kv[k]
        interactive_entities.append(ent)

    # Export referenced .md3 / .ms3d models into the same .bin buffer
    models_meta = {}
    for mrel in sorted(referenced_models):
        mkey = os.path.splitext(mrel.replace('\\', '/').lower())[0]
        mbase = os.path.basename(mkey)
        mpath = exact_models.get(mkey) or base_models.get(mbase)
        if not mpath:
            continue
        ext = os.path.splitext(mpath)[1].lower()
        surfs = []
        if ext == '.md3':
            surfs = parse_md3_file(mpath, shaders, exact_imgs, base_imgs)
        elif ext == '.ms3d':
            surfs = parse_ms3d_file(mpath, mbase, shaders, exact_imgs, base_imgs)
        if not surfs:
            continue

        surf_entries = []
        for sf in surfs:
            bverts = sf['verts']
            binds = sf['indices']
            nv = len(bverts)
            ni = len(binds)
            if nv == 0 or ni == 0:
                continue
            pos_buf = bytearray(nv * 12)
            norm_buf = bytearray(nv * 12)
            uv_buf = bytearray(nv * 8)
            lmuv_buf = bytearray(nv * 8)
            for idx, vt in enumerate(bverts):
                struct.pack_into('<3f', pos_buf, idx * 12, vt[0], vt[1], vt[2])
                struct.pack_into('<3f', norm_buf, idx * 12, vt[7], vt[8], vt[9])
                struct.pack_into('<2f', uv_buf, idx * 8, vt[3], vt[4])
                struct.pack_into('<2f', lmuv_buf, idx * 8, vt[5], vt[6])
            idx_buf = struct.pack(f'<{ni}I', *binds)
            entry = {
                'texName': sf['texName'],
                'texUrl': sf['texUrl'],
                'lmUrl': None,
                'props': sf['props'],
                'numVerts': nv,
                'numIndices': ni,
                'posOffset': byte_offset,
                'normOffset': byte_offset + len(pos_buf),
                'uvOffset': byte_offset + len(pos_buf) + len(norm_buf),
                'lmuvOffset': byte_offset + len(pos_buf) + len(norm_buf) + len(uv_buf),
                'idxOffset': byte_offset + len(pos_buf) + len(norm_buf) + len(uv_buf) + len(lmuv_buf),
            }
            for chunk in (pos_buf, norm_buf, uv_buf, lmuv_buf, idx_buf):
                bin_chunks.append(chunk)
                byte_offset += len(chunk)
            surf_entries.append(entry)
            total_verts += nv
            total_tris += ni // 3

        if surf_entries:
            models_meta[mrel] = surf_entries
            print(f"  Exported model {mrel} ({os.path.basename(mpath)}, {len(surf_entries)} surfs)")

    bin_path = os.path.join(DATA_OUT_DIR, f'{scene_id}.bin')
    with open(bin_path, 'wb') as f:
        for chunk in bin_chunks:
            f.write(chunk)

    # Export compact BSP collision tree (native Q3/RTCW coordinates)
    # Header: 6 uint32 counts: numPlanes, numNodes, numLeafs, numLeafBrushes, numBrushes, numBrushSides
    poff, plen = lumps[2]
    n_planes = plen // 16
    planes_bytes = data[poff:poff + n_planes * 16]

    noff, nlen = lumps[3]
    n_nodes = nlen // 36
    nodes_buf = bytearray(n_nodes * 12)
    for i in range(n_nodes):
        plane_num, c0, c1 = struct.unpack_from('<3i', data, noff + i * 36)
        struct.pack_into('<3i', nodes_buf, i * 12, plane_num, c0, c1)

    loff, llen = lumps[4]
    n_leafs = llen // 48
    leafs_buf = bytearray(n_leafs * 8)
    for i in range(n_leafs):
        first_lb, num_lb = struct.unpack_from('<2i', data, loff + i * 48 + 40)
        struct.pack_into('<2i', leafs_buf, i * 8, first_lb, num_lb)

    lboff, lblen = lumps[6]
    n_leafbrushes = lblen // 4
    leafbrushes_bytes = data[lboff:lboff + n_leafbrushes * 4]

    boff, blen = lumps[8]
    n_brushes = blen // 12
    brushes_buf = bytearray(n_brushes * 12)
    for i in range(n_brushes):
        first_side, num_sides, tex_idx = struct.unpack_from('<3i', data, boff + i * 12)
        contents = tex_contents_list[tex_idx] if 0 <= tex_idx < ntex else 1
        struct.pack_into('<2iI', brushes_buf, i * 12, first_side, num_sides, contents)

    bsoff, bslen = lumps[9]
    n_brushsides = bslen // 8
    brushsides_buf = bytearray(n_brushsides * 8)
    for i in range(n_brushsides):
        plane_num, tex_idx = struct.unpack_from('<2i', data, bsoff + i * 8)
        sflags = tex_flags_list[tex_idx] if 0 <= tex_idx < ntex else 0
        struct.pack_into('<iI', brushsides_buf, i * 8, plane_num, sflags)

    col_path = os.path.join(DATA_OUT_DIR, f'{scene_id}.col.bin')
    with open(col_path, 'wb') as f:
        f.write(struct.pack('<6I', n_planes, n_nodes, n_leafs, n_leafbrushes, n_brushes, n_brushsides))
        f.write(planes_bytes)
        f.write(nodes_buf)
        f.write(leafs_buf)
        f.write(leafbrushes_bytes)
        f.write(brushes_buf)
        f.write(brushsides_buf)
    col_size = os.path.getsize(col_path)
    print(f"  Wrote {col_path} ({col_size / 1024:.1f} KB) | planes={n_planes}, nodes={n_nodes}, leafs={n_leafs}, brushes={n_brushes}")

    center = [(min_pt[k] + max_pt[k]) * 0.5 for k in range(3)]
    size = [max_pt[k] - min_pt[k] for k in range(3)]

    meta = {
        'id': scene_id,
        'label': label,
        'description': description,
        'binUrl': f'data/{scene_id}.bin',
        'colUrl': f'data/{scene_id}.col.bin',
        'scale': SCALE,
        'hasLightmaps': len(lm_urls) > 0,
        'stats': {
            'batches': len(manifest_batches),
            'vertices': total_verts,
            'triangles': total_tris,
            'texturesMatched': matched_tex,
            'texturesTotal': ntex,
        },
        'bounds': {
            'min': [round(v, 2) for v in min_pt],
            'max': [round(v, 2) for v in max_pt],
            'center': [round(v, 2) for v in center],
            'size': [round(v, 2) for v in size],
        },
        'spawns': spawns,
        'submodels': submodels_meta,
        'models': models_meta,
        'entities': interactive_entities,
        'batches': manifest_batches,
    }
    json_path = os.path.join(DATA_OUT_DIR, f'{scene_id}.json')
    with open(json_path, 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False)

    print(f"  Wrote {bin_path} ({byte_offset / 1024 / 1024:.2f} MB), {total_verts} verts, {total_tris} tris")
    print(f"  Bounds center={meta['bounds']['center']}, size={meta['bounds']['size']}, spawns={len(spawns)}")


def main():
    print("Indexing workspace images...")
    exact_imgs, base_imgs = index_images()
    print(f"  Found {len(exact_imgs)} path-indexed images, {len(base_imgs)} unique basenames")
    print("Parsing .shader files...")
    shaders = parse_shaders()
    print(f"  Parsed {len(shaders)} shader definitions")

    print("Indexing workspace models (.md3/.ms3d)...")
    exact_models, base_models = index_models()
    print(f"  Found {len(exact_models)} path-indexed models, {len(base_models)} unique basenames")

    convert_bsp(
        scene_id='honmao',
        bsp_rel_path='honmao/honmao.bsp',
        lm_dir_rel='honmao/honmao',
        label='紅毛城 (Honmao)',
        description='淡水紅毛城場景 (Wolfenstein: ET 自製地圖)',
        shaders=shaders,
        exact_imgs=exact_imgs,
        base_imgs=base_imgs,
        exact_models=exact_models,
        base_models=base_models,
    )
    convert_bsp(
        scene_id='taipei',
        bsp_rel_path='taipei/taipei.bsp',
        lm_dir_rel='taipei/taipei',
        label='台北 (Taipei)',
        description='台北街景與車站場景 (含烘焙光照貼圖)',
        shaders=shaders,
        exact_imgs=exact_imgs,
        base_imgs=base_imgs,
        exact_models=exact_models,
        base_models=base_models,
    )
    print("\nAll conversions completed!")


if __name__ == '__main__':
    main()
