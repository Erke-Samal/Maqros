Third-party code, not mine: the reading engine of the Foliate app.
https://github.com/johnfactotum/foliate-js (MIT), commit 78914aef4466eb960965702401634c2cb348e9b1.
Only the files needed for EPUB, PDF, MOBI, FB2 and CBZ. Inside: PDF.js (Apache 2.0), zip.js (BSD-3), fflate (MIT).

My changes:
- paginator.js: no 100 ms pause after every page, and a chapter that did not open no longer blocks the next page. A chapter that starts on a new page no longer gets an empty column before its title in WebKit.
  `scrollOn` moves the text by itself.
  The empty edges between two chapters are not reported as a place, so the progress no longer jumps there and back.
- paginator.js and fixed-layout.js: every page goes through `../safe-page.js` before it is shown, so nothing in a book can run.
- pdf.js: gives the numbers printed on the pages (`book.pageLabels`). It closes a book the way PDF.js 6 does it. `book.drawPage` can draw a page instead of PDF.js (`../pdf-pages.js`).
- fixed-layout.js: shows a page without its empty margins. pdf.js and comic-book.js give a small picture to find them.
- epub.js: a series of EPUB 3 is not lost. fb2.js gives the series too, and the year of the paper book when there is no date.
- history.js: a part of view.js. It remembers what the reader saw at a place (`before`), and one pull of the slider is one jump.
- view.js: a zip is opened through `../unpack-limits.js`, so a small file that is huge inside is refused. mobi.js: limits for fonts and for a compressed record.
- comic-book.js: takes pictures with big letters in the ending too (.JPG), and skips the hidden files of a Mac.
  It reads ComicInfo.xml (`../comic-info.js`) and gives the size of a picture.
- fixed-layout.js: a picture over two pages stands alone. view.js: a comic can be one long strip (`../comic-strip.js`), and the place in it is also the part of the page.

PDF.js in vendor/pdfjs is newer than in foliate-js: version 6.5.438 from the npm package pdfjs-dist, with its wasm decoders.
It is the `legacy` build: a phone can have an older browser inside than a computer.
The two css files are from the tag v6.5.438 on GitHub.
