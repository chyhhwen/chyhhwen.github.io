"""重新產生標題字型：俐方體 11 號（Cubic 11，SIL OFL 1.1）裡這個網站用得到的字。

整套字型 400 KB，網站只帶用到的幾百個字。改了標題、按鈕或作品名稱之後，如果有字變成別的字型，就重跑一次：

    py -m pip install fonttools brotli
    py tools/subset-font.py 路徑/Cubic_11.ttf

完整的字型在 https://github.com/ACh-K/Cubic-11 。
"""
import re
import sys
from pathlib import Path

from fontTools import subset

ROOT = Path(__file__).resolve().parent.parent
SOURCES = ['index.html', '404.html', 'data/notes.json', 'assets/js/main.js', 'assets/js/garden/screens.js']
OUT = ROOT / 'assets/fonts/cubic-11.woff2'

if len(sys.argv) != 2:
    sys.exit(__doc__)

text = ''.join((ROOT / name).read_text('utf-8') for name in SOURCES)
text = re.sub(r'//.*', '', text)  # 程式註解裡的字不用帶
chars = {c for c in text if ord(c) > 0x2E00 or c in '，。、；：「」『』！？（）…—～·'} | {chr(c) for c in range(0x20, 0x7F)}

options = subset.Options()
options.flavor = 'woff2'
options.layout_features = ['*']
options.name_IDs = ['*']  # 留著版權和授權的資訊
options.notdef_outline = True
font = subset.load_font(sys.argv[1], options)
have = set(font.getBestCmap())
missing = sorted(c for c in chars if ord(c) not in have)
sub = subset.Subsetter(options)
sub.populate(unicodes=[ord(c) for c in chars])
sub.subset(font)
OUT.parent.mkdir(parents=True, exist_ok=True)
subset.save_font(font, str(OUT), options)
print(f'{OUT.relative_to(ROOT)}  {OUT.stat().st_size / 1024:.1f} KB，{len(chars) - len(missing)} 個字')
if missing:
    print('字型裡沒有：', ''.join(missing))
