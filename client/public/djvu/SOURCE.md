Third-party code, not mine: DjVu.js library 0.5.4, decodes DjVu pages in a Web Worker.
https://github.com/RussCoder/djvujs, file djvu.js from the release L.0.5.4_V.0.10.1.
License: GNU GPL v2 or later (LICENSE in this folder). It is a separate file and is loaded only for .djvu books.

I changed it on 2026-12-26 because the first page of a big scan needed more than 10 seconds. Every changed place
has a comment that starts with "Maqros:". The pages look the same, only faster:
- Bitmap keeps one byte for a pixel, not one bit
- decodeBitmap and decodeBitmapRef move the context along the row and don't collect it again for every pixel
- IWDecoder skips empty blocks and goes through the picture row by row
- a background picture with more than 12 million pixels is made two times smaller (the text on it is not)
