"""Rebuild the committed Noto UI subsets from pinned Google Fonts originals.

Usage: python scripts/subset-ui-fonts.py DIRECTORY_WITH_hi_ja_ko_TTF
Requires fonttools[woff], a built multilingual dist, and the source files
recorded in public/fonts/ui/SOURCES.txt. Local textual content never leaves
the checkout. Unicode outside of the authored interface uses full Noto subsets.
"""
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import sys
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

source = Path(sys.argv[1])
out = Path("public/fonts/ui")
out.mkdir(parents=True, exist_ok=True)
families = {
    "hi": ("Noto Sans Devanagari Variable", "14ec4af41f27482216d1c2229f417ff9b1425e1babb014e57d1d40d03229853e"),
    "ja": ("Noto Sans JP Variable", "c2f3b4d463500a2ddcd3849cded1fceeb9fd6d1c32e6cbecd568453ba50fc68f"),
    "ko": ("Noto Sans KR Variable", "194018e6b2b293a7964f037b25c0249ce1418bc9ab3c971060a03aa57861e252"),
}

class PageText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.hidden = False
        self.chars = set()

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.hidden = True
        for key, value in attrs:
            if key in ("placeholder", "aria-label", "alt") and value:
                self.chars.update(value)

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.hidden = False

    def handle_data(self, data):
        if not self.hidden:
            self.chars.update(data)

def unicode_ranges(values):
    runs = []
    for number in sorted(values):
        if runs and runs[-1][1] + 1 == number:
            runs[-1][1] = number
        else:
            runs.append([number, number])
    return ",".join("U+%X" % a if a == b else "U+%X-%X" % (a, b) for a, b in runs)

for lang, (family, digest) in families.items():
    file = source / (lang + ".ttf")
    assert sha256(file.read_bytes()).hexdigest() == digest, file
    home = PageText()
    home.feed(Path("dist", lang, "index.html").read_text(encoding="utf8"))
    home.chars.update(chr(cp) for cp in range(32, 127))
    strings = json.loads(Path("src/i18n/messages", lang + ".json").read_text(encoding="utf8"))
    all_chars = set("".join(strings.values())) | home.chars
    # Preserve regional OpenType substitutions and shaping, including Indic conjuncts.
    with TTFont(file) as original:
        available = set(original.getBestCmap())
    css = []
    for part, chars in [("home", home.chars), ("tools", all_chars-home.chars)]:
        points = set(map(ord, chars)) & available
        if not points:
            continue
        options = subset.Options()
        options.layout_features = ["*"]
        with TTFont(file, recalcTimestamp=False) as font:
            subsetter = subset.Subsetter(options=options)
            subsetter.populate(unicodes=points)
            subsetter.subset(font)
            # The interface uses the default width. Retain all weight masters.
            if "fvar" in font:
                for axis in font["fvar"].axes:
                    if axis.axisTag == "wdth":
                        instantiateVariableFont(font, {"wdth": axis.defaultValue}, inplace=True)
                        break
            font.flavor = "woff2"
            name = lang + "-" + part + ".woff2"
            font.save(out / name)
        css.append("@font-face{font-family:'" + family + "';font-style:normal;font-display:swap;"
                   "font-weight:100 900;src:url('/fonts/ui/" + name + "') format('woff2');unicode-range:"
                   + unicode_ranges(points) + ";}")
        print(lang, part, len(points), (out / name).stat().st_size, flush=True)
    (out / (lang + ".css")).write_text("\n".join(css) + "\n", encoding="utf8")

