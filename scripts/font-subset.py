"""
Cuts public/fonts/vazirmatn-arabic-var.woff2 from the full Vazirmatn (npm pack vazirmatn; fonts/variable/Vazirmatn[wght].ttf).
The letters are those the file already holds; the space and the no-break space are always in it (src/ui/fonts.css says why).
    pip install fonttools brotli && python3 scripts/font-subset.py <full.ttf>
"""
import sys
from fontTools import subset
from fontTools.ttLib import TTFont

OUT = 'public/fonts/vazirmatn-arabic-var.woff2'
now = TTFont(OUT)
options = subset.Options()
options.flavor = 'woff2'
options.name_IDs = ['*']
options.notdef_outline = True
options.recalc_bounds = False
options.layout_features = sorted({r.FeatureTag for t in ('GSUB', 'GPOS') for r in now[t].table.FeatureList.FeatureRecord})
font = subset.load_font(sys.argv[1], options)
cut = subset.Subsetter(options)
cut.populate(unicodes=sorted({*now.getBestCmap(), 0x20, 0xA0}))
cut.subset(font)
subset.save_font(font, OUT, options)
