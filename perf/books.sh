#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under section 7: see NOTICE
# makes heavy books for the speed test in perf/.books. needs pdftoppm, pdfunite, c44, djvm and python3
set -e
cd "$(dirname "$0")"
mkdir -p .books
cd .books
SRC=../../samples/calculus-made-easy.pdf

# 2900 pages
[ -f big.pdf ] || pdfunite $SRC $SRC $SRC $SRC $SRC $SRC $SRC $SRC $SRC $SRC big.pdf

# 6 color pages of about 4000x5700, the slowest thing for a DjVu decoder
if [ ! -f big.djvu ]; then
  pdftoppm -f 20 -l 25 -scale-to-x 4000 -scale-to-y 5700 $SRC p
  i=1; for f in p-*.ppm; do mv $f p$i.ppm; i=$((i + 1)); done
  for n in 1 2 3 4 5 6; do c44 -dpi 600 p$n.ppm p$n.djvu & done
  wait
  djvm -c big.djvu p1.djvu p2.djvu p3.djvu p4.djvu p5.djvu p6.djvu
  rm p?.ppm p?.djvu
fi

# 2 MB in one section, and an epub with 60 chapters
[ -f big.epub ] || python3 - <<'PY'
import random, zipfile
random.seed(1)
words = "reading the page of a long book where every word is a little different and nothing else happens at all".split()
text = lambda n: "".join(f"<p>{' '.join(random.choices(words, k=80)).capitalize()}.</p>\n" for _ in range(n))
chapters = "".join(f"<section><title><p>Chapter {i}</p></title>{text(100)}</section>" for i in range(1, 46))
open("big.fb2", "w").write('<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">'
    "<description><title-info><book-title>Big FB2</book-title><lang>en</lang></title-info></description>"
    f"<body><section>{chapters}</section></body></FictionBook>")
with zipfile.ZipFile("big.epub", "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("mimetype", "application/epub+zip", zipfile.ZIP_STORED)
    z.writestr("META-INF/container.xml", '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="b.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    ids = range(1, 61)
    z.writestr("b.opf", '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">big</dc:identifier><dc:title>Big EPUB</dc:title><dc:language>en</dc:language></metadata><manifest>'
        + "".join(f'<item id="c{i}" href="c{i}.xhtml" media-type="application/xhtml+xml"/>' for i in ids) + "</manifest><spine>" + "".join(f'<itemref idref="c{i}"/>' for i in ids) + "</spine></package>")
    for i in ids:
        z.writestr(f"c{i}.xhtml", f'<html xmlns="http://www.w3.org/1999/xhtml"><head><title>{i}</title></head><body><h1>Chapter {i}</h1>{text(150)}</body></html>')
PY
ls -l
