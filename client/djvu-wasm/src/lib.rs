// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// DjVu for the reader. djvu-rs decodes, here is only what the page needs: a png, the words and the contents.
// The ready npm package of djvu-rs has no contents and gives raw pixels, they are too big to keep
use djvu_rs::djvu_render::{RenderOptions, render_pixmap};
use djvu_rs::text::{TextZone, TextZoneKind};
use djvu_rs::{DjVuBookmark, DjVuDocument};
use serde::Serialize;
use wasm_bindgen::prelude::*;

// a scan of 600 dpi is 35 million pixels, no screen shows so many. A4 at 400 dpi still fits
const MAX_PIXELS: u64 = 16_000_000;

type Res<T> = Result<T, String>;

#[derive(Serialize)]
struct Word<'a> {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    text: &'a str,
}

#[derive(Serialize)]
struct Item {
    label: String,
    page: Option<usize>,
    children: Vec<Item>,
}

#[wasm_bindgen(getter_with_clone)]
pub struct Page {
    pub width: u32,
    pub height: u32,
    pub png: Vec<u8>,
    /// json, a list of Word
    pub words: String,
}

#[wasm_bindgen]
pub struct Book {
    doc: DjVuDocument,
    page_ids: Vec<String>,
}

impl Book {
    fn parse(data: &[u8]) -> Res<Book> {
        let doc = DjVuDocument::parse(data).map_err(|e| e.to_string())?;
        let parts = doc.component_directory().unwrap_or_default();
        let page_ids = parts.into_iter().filter(|p| p.kind == 'P').map(|p| p.id).collect();
        Ok(Book { doc, page_ids })
    }

    fn draw_page(&self, index: usize) -> Res<Page> {
        let page = self.doc.page(index).map_err(|e| e.to_string())?;
        let (width, height) = fit(page.width() as u32, page.height() as u32);
        // permissive: a damaged page is shown as far as it can be read
        let options = RenderOptions { width, height, permissive: true, ..Default::default() };
        let picture = render_pixmap(page, &options).map_err(|e| e.to_string())?;
        // bad text is not a reason to hide the page
        let layer = page.text_layer_at_size(picture.width, picture.height).ok().flatten();
        let mut words = Vec::new();
        if let Some(layer) = &layer {
            collect_words(&layer.zones, &mut words);
        }
        Ok(Page {
            width: picture.width,
            height: picture.height,
            png: to_png(&picture.data, picture.width, picture.height)?,
            words: serde_json::to_string(&words).map_err(|e| e.to_string())?,
        })
    }

    fn items(&self, list: &[DjVuBookmark]) -> Vec<Item> {
        list.iter()
            .map(|b| Item { label: b.title.clone(), page: self.page_of(&b.url), children: self.items(&b.children) })
            .collect()
    }

    /// a link is "#12", "#page=12" or the name of the page file, "#p0012.djvu"
    fn page_of(&self, url: &str) -> Option<usize> {
        let target = url.strip_prefix('#')?;
        if let Some(index) = self.page_ids.iter().position(|id| id == target) {
            return Some(index);
        }
        let number: usize = target.trim_start_matches("page").trim_start_matches(['=', '_']).trim().parse().ok()?;
        (1..=self.doc.page_count()).contains(&number).then(|| number - 1)
    }
}

#[wasm_bindgen]
impl Book {
    pub fn open(data: &[u8]) -> Result<Book, JsError> {
        Book::parse(data).map_err(|e| JsError::new(&e))
    }

    pub fn count(&self) -> usize {
        self.doc.page_count()
    }

    pub fn draw(&self, index: usize) -> Result<Page, JsError> {
        self.draw_page(index).map_err(|e| JsError::new(&e))
    }

    /// json, a tree of Item
    pub fn contents(&self) -> String {
        serde_json::to_string(&self.items(self.doc.bookmarks())).unwrap_or_else(|_| "[]".into())
    }

    pub fn text(&self, index: usize) -> String {
        self.doc.page(index).ok().and_then(|p| p.text().ok().flatten()).unwrap_or_default()
    }
}

/// makes a big page 2, 3... times smaller, a whole number keeps the letters even
fn fit(width: u32, height: u32) -> (u32, u32) {
    let small = |n: u32| (width.div_ceil(n).max(1), height.div_ceil(n).max(1));
    let fits = |n: &u32| u64::from(small(*n).0) * u64::from(small(*n).1) <= MAX_PIXELS;
    small((1..).find(fits).unwrap_or(1))
}

fn collect_words<'a>(zones: &'a [TextZone], out: &mut Vec<Word<'a>>) {
    for zone in zones {
        let text = zone.text.trim();
        // some books have no words, only lines or the whole page
        if zone.kind != TextZoneKind::Word && !zone.children.is_empty() {
            collect_words(&zone.children, out);
        } else if !text.is_empty() {
            let r = &zone.rect;
            out.push(Word { x: r.x, y: r.y, width: r.width, height: r.height, text });
        }
    }
}

/// most scans are black and white, one byte for a pixel is enough for them
fn to_png(rgba: &[u8], width: u32, height: u32) -> Res<Vec<u8>> {
    let gray = rgba.chunks_exact(4).all(|p| p[0] == p[1] && p[1] == p[2]);
    let (color, pixels): (_, Vec<u8>) = if gray {
        (png::ColorType::Grayscale, rgba.chunks_exact(4).map(|p| p[0]).collect())
    } else {
        (png::ColorType::Rgb, rgba.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect())
    };
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_color(color);
    encoder.set_compression(png::Compression::Fastest);
    let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
    writer.write_image_data(&pixels).map_err(|e| e.to_string())?;
    writer.finish().map_err(|e| e.to_string())?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_bytes() -> Vec<u8> {
        std::fs::read("../../samples/foundations-of-geometry.djvu").unwrap()
    }

    #[test]
    fn page_has_picture_and_words_inside_it() {
        let book = Book::parse(&sample_bytes()).unwrap();
        let page = (0..book.count()).map(|i| book.draw_page(i).unwrap()).find(|p| p.words != "[]").expect("no text");
        assert!(page.png.starts_with(b"\x89PNG"));
        let words: Vec<serde_json::Value> = serde_json::from_str(&page.words).unwrap();
        for w in &words {
            let n = |key: &str| w[key].as_u64().unwrap();
            assert!(n("x") + n("width") <= page.width as u64 + 2, "{w}");
            assert!(n("y") + n("height") <= page.height as u64 + 2, "{w}");
        }
    }

    #[test]
    fn links_to_pages() {
        let book = Book::parse(&sample_bytes()).unwrap();
        assert_eq!(book.page_of("#1"), Some(0));
        assert_eq!(book.page_of("#page=2"), Some(1));
        assert_eq!(book.page_of("#0"), None);
        assert_eq!(book.page_of("#99999"), None);
        assert_eq!(book.page_of("http://example.com"), None);
        for (i, id) in book.page_ids.iter().enumerate() {
            assert_eq!(book.page_of(&format!("#{id}")), Some(i));
        }
    }

    #[test]
    fn big_page_is_made_smaller() {
        assert_eq!(fit(1967, 3050), (1967, 3050));
        assert_eq!(fit(4959, 7017), (2480, 3509));
    }

    #[test]
    fn broken_file_does_not_crash() {
        assert!(Book::parse(b"not a djvu").is_err());
        let data = sample_bytes();
        if let Ok(book) = Book::parse(&data[..data.len() / 2]) {
            for i in 0..book.count() {
                let _ = book.draw_page(i);
            }
        }
    }
}
