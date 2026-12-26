// DjVu for the reader. foliate-js can't open it, so here a .djvu becomes the same kind of "book" object
// that foliate-js makes from a pdf: a list of pages, every page is a small html with a picture and text over it
const KEEP_PAGES = 12; // a drawn page is ~0.5 MB, a scan of 600 pages would fill the memory

function loadLibrary() {
  if (window.DjVu) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/djvu/djvu.js';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Could not load the DjVu decoder'));
    document.head.append(script);
  });
}

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const ruler = document.createElement('canvas').getContext('2d');

// invisible text exactly over the scanned words, so it can be selected and highlighted
// djvu counts y from the bottom of the page, so css "bottom" and not "top"
function textSpan({ x, y, width, height, text }) {
  ruler.font = `${height}px sans-serif`;
  const stretch = width / (ruler.measureText(text).width || 1);
  return `<span style="left:${x}px;bottom:${y}px;font-size:${height}px;transform:scaleX(${stretch})">${escapeHtml(text)} </span>`;
}

function pageHtml({ url, width, height }, zones) {
  return `<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=${width}, height=${height}">
    <style>
      html, body { margin: 0; }
      img { display: block; width: ${width}px; height: ${height}px; }
      .textLayer span { position: absolute; white-space: pre; line-height: 1; font-family: sans-serif; color: transparent; transform-origin: 0 0; }
      .textLayer { position: absolute; top: 0; left: 0; width: ${width}px; height: ${height}px; }
    </style>
    <img src="${url}" alt=""><div class="textLayer">${(zones ?? []).map(textSpan).join('')}</div>`;
}

export async function makeDjVu(file) {
  await loadLibrary();
  // decoding is slow, in a worker the page doesn't freeze. two workers: two pages of a spread at the same time
  const workers = [new window.DjVu.Worker(), new window.DjVu.Worker()];
  const [worker] = workers; // for the questions about the whole book
  await Promise.all(workers.map(async (w) => w.createDocument(await file.arrayBuffer())));
  const [count, contents] = await worker.run(worker.doc.getPagesQuantity(), worker.doc.getContents());

  let preload;
  const pages = new Map(); // index -> promise of { image, src }
  const free = ({ image, src }) => [image, src].forEach((url) => URL.revokeObjectURL(url));

  async function draw(index) {
    const w = workers[index % 2];
    const [image, zones] = await w.run(w.doc.getPage(index + 1).createPngObjectUrl(), w.doc.getPage(index + 1).getNormalizedTextZones());
    return { image: image.url, src: URL.createObjectURL(new Blob([pageHtml(image, zones)], { type: 'text/html' })) };
  }

  function load(index) {
    const page = pages.get(index) ?? draw(index);
    pages.delete(index);
    pages.set(index, page); // newest at the end
    page.catch(() => pages.delete(index));
    if (pages.size > KEEP_PAGES) {
      const [oldest, old] = pages.entries().next().value;
      pages.delete(oldest);
      old.then(free, () => {});
    }
    return page;
  }

  // the table of contents has links like "#12", only the library knows which page it is
  const pageOf = async (href) => ({ index: ((await worker.doc.getPageNumberByUrl(href).run()) ?? 1) - 1 });
  const tocItem = (item) => ({ label: item.description, href: item.url, subitems: item.children?.map(tocItem) });

  const book = {
    metadata: {},
    rendition: { layout: 'pre-paginated' },
    toc: contents?.map(tocItem) ?? [],
    sections: Array.from({ length: count }, (_, index) => ({
      id: index,
      size: 1000,
      load: async () => {
        // foliate-js asks for the right page only when the left one is ready, so I start it now. page 0 is alone
        const hasPair = book.rendition.spread !== 'none' && index % 2 === 1 && index + 1 < count;
        if (hasPair) load(index + 1);
        const { src } = await load(index);
        // the next two pages are decoded while you read this one. not at once: a worker does one page
        // at a time, and the second page of the open spread must not wait for them
        clearTimeout(preload);
        preload = setTimeout(() => {
          for (const next of [index + 1, index + 2]) if (next < count) load(next);
        }, 400);
        return src;
      },
    })),
    resolveHref: pageOf,
    splitTOCHref: async (href) => [(await pageOf(href)).index, null],
    getTOCFragment: (doc) => doc.documentElement,
    getCover: async () => (await fetch((await load(0)).image)).blob(),
    getPageText: (index) => worker.doc.getPage(index + 1).getText().run(),
    destroy: () => {
      clearTimeout(preload);
      for (const page of pages.values()) page.then(free, () => {});
      for (const w of workers) w.terminate();
    },
  };
  return book;
}
