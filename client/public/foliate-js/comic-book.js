import { findInfo, parseInfo } from '../comic-info.js' // Maqros

export const makeComicBook = async ({ entries, loadBlob, getSize }, file) => {
    const cache = new Map()
    const urls = new Map()
    const load = async name => {
        if (cache.has(name)) return cache.get(name)
        const src = URL.createObjectURL(await loadBlob(name))
        const page = URL.createObjectURL(
            new Blob([`<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin: 0"><img src="${src}"></body></html>`], { type: 'text/html' }))
        urls.set(name, [src, page])
        cache.set(name, page)
        return page
    }
    const unload = name => {
        urls.get(name)?.forEach?.(url => URL.revokeObjectURL(url))
        urls.delete(name)
        cache.delete(name)
    }

    const exts = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.svg', '.jxl', '.avif']
    const files = entries
        .map(entry => entry.filename)
        // Maqros: also .JPG, and without the hidden files of a Mac
        .filter(name => exts.some(ext => name.toLowerCase().endsWith(ext)) && !/(^|\/)(__MACOSX\/|\._)/.test(name))
        .sort(new Intl.Collator([], { numeric: true }).compare)
    if (!files.length) throw new Error('No supported image files in archive')

    const book = {}
    book.getCover = () => loadBlob(files[0])
    book.getPicture = async index => createImageBitmap(await loadBlob(files[index]))
    // Maqros: the name, the series and the direction from ComicInfo.xml, and the sizes of the pictures
    const infoName = findInfo(entries.map(entry => entry.filename))
    const info = infoName ? await loadBlob(infoName).then(parseInfo).catch(() => null) : null
    const sizes = new Map()
    const measure = async name => {
        const open = urls.get(name)?.[0] // the page is on the screen
        const url = open ?? URL.createObjectURL(await loadBlob(name))
        const image = new Image()
        try {
            await new Promise((resolve, reject) => Object.assign(image, { onload: resolve, onerror: reject, src: url }))
            return { width: image.naturalWidth, height: image.naturalHeight }
        } catch {
            return { width: 0, height: 0 } // a broken picture
        } finally {
            if (!open) URL.revokeObjectURL(url)
        }
    }
    const getPictureSize = name => {
        if (!sizes.has(name)) sizes.set(name, measure(name))
        return sizes.get(name)
    }
    book.metadata = { title: file.name, ...info?.metadata }
    book.dir = info?.dir
    book.sections = files.map((name, index) => ({
        id: name,
        load: () => load(name),
        unload: () => unload(name),
        size: getSize(name),
        getPictureSize: () => getPictureSize(name),
        pageSpread: info?.wide.has(index) ? 'center' : undefined,
    }))
    book.toc = files.map(name => ({ label: name, href: name }))
    book.rendition = { layout: 'pre-paginated' }
    book.resolveHref = href => ({ index: book.sections.findIndex(s => s.id === href) })
    book.splitTOCHref = href => [href, null]
    book.getTOCFragment = doc => doc.documentElement
    book.destroy = () => {
        for (const arr of urls.values())
            for (const url of arr) URL.revokeObjectURL(url)
    }
    return book
}
