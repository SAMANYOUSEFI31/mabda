"""Shapes the words of «طرح زنده» (docs/current/design/system/figures.md) into src/ui/figureWords.ts.
   pip install fonttools uharfbuzz brotli scikit-image pillow; npm pack @fontsource/noto-nastaliq-urdu
   python3 scripts/figures/words.py <noto-nastaliq-urdu-arabic-400-normal.woff2>
Each connected piece of a word gets its outline and the way the hand takes through it (the longest path of its skeleton, from
its right end); the dots are taken out and only their centres kept, because the product draws its own dot there."""
import sys, json, math, tempfile
import numpy as np, uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from PIL import Image, ImageDraw
from skimage.graph import MCP_Geometric
from skimage.measure import label
from skimage.morphology import skeletonize
from scipy.ndimage import distance_transform_edt

WORDS = dict(start='یادم باشد', thinking='شاید', basis='درست')
PAD = 40

font = TTFont(sys.argv[1]); font.flavor = None
ttf = tempfile.NamedTemporaryFile(suffix='.ttf', delete=False).name; font.save(ttf)
hbf = hb.Font(hb.Face(hb.Blob.from_file_path(ttf))); glyphs = font.getGlyphSet(); names = font.getGlyphOrder()

def contours(name, t):
    pen = DecomposingRecordingPen(glyphs); glyphs[name].draw(TransformPen(pen, t)); out = []
    for op in pen.value:
        if op[0] == 'moveTo': out.append([])
        out[-1].append(op)
    return out
def flat(ops):
    pts = []
    for op, a in ops:
        if op in ('moveTo', 'lineTo'): pts.append(a[0])
        elif op == 'curveTo':
            p = [pts[-1], *a]
            pts += [tuple(sum(c * q[d] for c, q in zip(((1-t)**3, 3*t*(1-t)**2, 3*t*t*(1-t), t**3), p)) for d in (0, 1)) for t in np.linspace(.1, 1, 10)]
        elif op == 'qCurveTo':
            off, end = list(a[:-1]), a[-1]
            for i, c in enumerate(off):
                e = end if i == len(off)-1 else ((c[0]+off[i+1][0])/2, (c[1]+off[i+1][1])/2); s = pts[-1]
                pts += [tuple((1-t)**2*s[d]+2*t*(1-t)*c[d]+t*t*e[d] for d in (0, 1)) for t in np.linspace(.125, 1, 8)]
    return pts
def n(v): return ('%.1f' % v).rstrip('0').rstrip('.').replace('-0', '0') if abs(v) < .05 else ('%.1f' % v).rstrip('0').rstrip('.')

out = {}
for key, word in WORDS.items():
    buf = hb.Buffer(); buf.add_str(word); buf.guess_segment_properties(); hb.shape(hbf, buf)
    x = y = 0; ink = []; dots = []
    for i, p in zip(buf.glyph_infos, buf.glyph_positions):
        name = names[i.codepoint]; t = (1, 0, 0, -1, x + p.x_offset, -(y + p.y_offset)); x += p.x_advance; y += p.y_advance
        cs = contours(name, t)
        if 'Dot' in name:
            for c in cs:
                q = np.array(flat(c)); lo, hi = q.min(0), q.max(0); w, h = hi - lo
                # two dots written in one move are one outline
                dots += [((lo+hi)/2 + (s*h*.6, 0), h/2) for s in (1, -1)] if w > 1.4*h else [((lo+hi)/2, h/2)]
        elif cs: ink.append((name, t, cs))
    every = np.array([q for _, _, cs in ink for c in cs for q in flat(c)] + [c + s for c, r in dots for s in (np.array([-r, -r]), np.array([r, r]))])
    lo, hi = every.min(0), every.max(0); W, H = (np.ceil(hi - lo) + 2 * PAD).astype(int); o = PAD - lo
    im = Image.new('L', (int(W), int(H)))
    for _, _, cs in ink:
        g = Image.new('L', im.size); d = ImageDraw.Draw(g)
        for c in cs:
            q = np.array(flat(c)); area = sum(a[0]*b[1]-b[0]*a[1] for a, b in zip(q, np.roll(q, -1, 0)))
            d.polygon([tuple(v + o) for v in q], fill=255 if c is cs[0] or area * first > 0 else 0)
            if c is cs[0]: first = area
        im.paste(255, mask=g)
    lab = label(np.array(im) > 0, connectivity=2); pieces = []
    for k in range(1, lab.max() + 1):
        m = lab == k
        if m.sum() < 200: continue
        sk = skeletonize(m); pts = np.argwhere(sk); cost = np.where(sk, 1.0, np.inf)
        far = lambda p: (lambda mcp: (lambda c: (tuple(pts[np.argmax([c[tuple(q)] for q in pts])]), mcp))(mcp.find_costs([p])[0]))(MCP_Geometric(cost))
        a, _ = far(tuple(pts[0])); b, mcp = far(a)
        way = np.array(mcp.traceback(b))[:, ::-1].astype(float)
        if way[0][0] < way[-1][0]: way = way[::-1]
        keep = way[np.linspace(0, len(way)-1, max(5, len(way)//70)).round().astype(int)]
        # a tooth the longest path passes by: the hand goes up it and comes back
        gap = np.hypot(*(pts[:, None, ::-1] - way[None]).transpose(2, 0, 1)); tip = pts[gap.min(1).argmax()]
        if gap.min(1).max() > 150:
            foot = np.hypot(*(keep - way[gap[gap.min(1).argmax()].argmin()]).T).argmin()
            keep = np.insert(keep, foot + 1, [tip[::-1], keep[foot]], 0)
        line = Image.new('L', im.size, 255); ImageDraw.Draw(line).line([tuple(v) for v in keep], fill=0, width=1)
        reach = distance_transform_edt(np.array(line) > 0)[m].max()
        length = np.hypot(*np.diff(keep, axis=0).T).sum()
        d = []
        for name, t, cs in ink:
            q = np.array(flat(cs[0])).mean(0) + o; inside = [lab[int(v[1]), int(v[0])] for v in np.array(flat(cs[0])) + o]
            if inside.count(k) > len(inside) / 3:
                pen = SVGPathPen(glyphs, ntos=n); glyphs[name].draw(TransformPen(pen, (t[0]/10, 0, 0, t[3]/10, (t[4]+o[0]-PAD)/10, (t[5]+o[1]-PAD)/10))); d.append(pen.getCommands())
        pieces.append(dict(right=float(np.argwhere(m)[:, 1].max()), ink=''.join(d), way='M' + 'L'.join(f'{n((v[0]-PAD)/10)} {n((v[1]-PAD)/10)}' for v in keep), reach=math.ceil(reach / 5) + 2, length=round(length / 10)))
    pieces.sort(key=lambda p: -p.pop('right'))
    dots.sort(key=lambda c: -c[0][0])
    out[key] = dict(word=word, w=math.ceil((W-2*PAD)/10), h=math.ceil((H-2*PAD)/10), strokes=pieces, dots=[[float(n((c[0]+o[0]-PAD)/10)), float(n((c[1]+o[1]-PAD)/10)), float(n(r/10))] for c, r in dots])
    print(word, out[key]['w'], out[key]['h'], [(p['length'], p['reach']) for p in pieces], len(dots), len(json.dumps(out[key])))
open('src/ui/figureWords.ts', 'w').write('''/**
 * GENERATED by scripts/figures/words.py; do not edit. The words of «طرح زنده», in units of 1/100 of the letter size.
 * Letterforms: Noto Nastaliq Urdu, Copyright 2022 The Noto Project Authors, SIL Open Font License 1.1.
 * `ink` an outline, `way` the hand's path through it, `reach` how wide the path must be to uncover the whole outline,
 * `length` of the path; `dots`: centre x, y and half height.
 */
export interface FigureWord { word: string; w: number; h: number; strokes: readonly { ink: string; way: string; reach: number; length: number }[]; dots: readonly (readonly [number, number, number])[] }
export const WORDS = ''' + json.dumps(out, ensure_ascii=False, indent=1) + ' satisfies Record<string, FigureWord>;\n')
