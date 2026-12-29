import { safePage } from '../safe-page.js' // Maqros
const parseViewport = str => str
    ?.split(/[,;\s]/) // NOTE: technically, only the comma is valid
    ?.filter(x => x)
    ?.map(x => x.split('=').map(x => x.trim()))

const getViewport = (doc, viewport) => {
    // use `viewBox` for SVG
    if (doc.documentElement.localName === 'svg') {
        const [, , width, height] = doc.documentElement
            .getAttribute('viewBox')?.split(/\s/) ?? []
        return { width, height }
    }

    // get `viewport` `meta` element
    const meta = parseViewport(doc.querySelector('meta[name="viewport"]')
        ?.getAttribute('content'))
    if (meta) return Object.fromEntries(meta)

    // fallback to book's viewport
    if (typeof viewport === 'string') return parseViewport(viewport)
    if (viewport?.width && viewport.height) return viewport

    // if no viewport (possibly with image directly in spine), get image size
    const img = doc.querySelector('img')
    if (img) return { width: img.naturalWidth, height: img.naturalHeight }

    // just show *something*, i guess...
    console.warn(new Error('Missing viewport properties'))
    return { width: 1000, height: 2000 }
}

// what is shown of the two open pages. their lines must stay on one level, so both are cut at the same height
const cropPair = (...frames) => {
    const cut = frames.filter(({ box }) => box)
    const top = Math.min(...cut.map(({ box }) => box[1]))
    const bottom = Math.max(...cut.map(({ box }) => box[3]))
    const wide = Math.max(...cut.map(({ box }) => box[2] - box[0]))
    return frames.map(frame => {
        const { width, height, box } = frame
        if (!width) return frame
        const page = { width, height, x: 0, y: 0 }
        if (!box) return { ...frame, page }
        // the narrow page gets more of its margin, then both have the same width
        const x = Math.max(0, Math.min(box[0] - (wide - box[2] + box[0]) / 2, 1 - wide))
        Object.assign(page, { x: x * width, y: top * height })
        return { ...frame, page, width: wide * width, height: (bottom - top) * height }
    })
}

export class FixedLayout extends HTMLElement {
    static observedAttributes = ['zoom']
    #root = this.attachShadow({ mode: 'closed' })
    #observer = new ResizeObserver(() => this.#render())
    #spreads
    #index = -1
    defaultViewport
    spread
    #portrait = false
    #left
    #right
    #center
    #side
    #zoom
    #turn = 0 // number of the last asked spread, older ones that still load are dropped
    #drop
    #crop = null // index -> promise of [left, top, right, bottom], parts of the page
    constructor() {
        super()

        const sheet = new CSSStyleSheet()
        this.#root.adoptedStyleSheets = [sheet]
        sheet.replaceSync(`:host {
            width: 100%;
            height: 100%;
            display: flex;
            justify-content: center;
            justify-content: safe center; /* the left side of a big page can be reached */
            align-items: center;
            overflow: auto;
        }`)

        this.#observer.observe(this)
    }
    attributeChangedCallback(name, _, value) {
        switch (name) {
            case 'zoom':
                this.#zoom = value !== 'fit-width' && value !== 'fit-page'
                    ? parseFloat(value) : value
                this.#render()
                break
        }
    }
    get crop() {
        return this.#crop
    }
    set crop(crop) {
        if (crop === this.#crop) return
        this.#crop = crop
        const frames = [this.#left, this.#right, this.#center].filter(frame => frame && !frame.blank)
        Promise.all(frames.map(async frame => {
            const box = await this.#cropBox(frame.index)
            if (crop === this.#crop) frame.box = box
        })).then(() => crop === this.#crop && this.#render())
    }
    async #cropBox(index) {
        return this.#crop?.(index).catch(() => null)
    }
    async #createFrame({ index, src: srcOption }) {
        const box = srcOption ? this.#cropBox(index) : null
        const srcOptionIsString = typeof srcOption === 'string'
        const src = srcOptionIsString ? srcOption : srcOption?.src
        const onZoom = srcOptionIsString ? null : srcOption?.onZoom
        const element = document.createElement('div')
        element.setAttribute('dir', 'ltr')
        const iframe = document.createElement('iframe')
        element.append(iframe)
        Object.assign(iframe.style, {
            border: '0',
            display: 'none',
            overflow: 'hidden',
        })
        // `allow-scripts` is needed for events because of WebKit bug
        // https://bugs.webkit.org/show_bug.cgi?id=218086
        iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts')
        iframe.setAttribute('scrolling', 'no')
        iframe.setAttribute('part', 'filter')
        this.#root.append(element)
        if (!src) return { blank: true, element, iframe }
        const page = await safePage(src) // Maqros
        return new Promise(resolve => {
            iframe.addEventListener('load', async () => {
                page.free()
                const doc = iframe.contentDocument
                this.dispatchEvent(new CustomEvent('load', { detail: { doc, index } }))
                const { width, height } = getViewport(doc, this.defaultViewport)
                resolve({
                    element, iframe, index,
                    box: await box,
                    width: parseFloat(width),
                    height: parseFloat(height),
                    onZoom,
                })
            }, { once: true })
            iframe.src = page.url
        })
    }
    #render(side = this.#side) {
        if (!side) return
        const [left, right] = cropPair(this.#left ?? {}, this.#center ?? this.#right ?? {})
        const target = side === 'left' ? left : right
        const { width, height } = this.getBoundingClientRect()
        const portrait = this.spread !== 'both' && this.spread !== 'portrait'
            && height > width
        this.#portrait = portrait
        const blankWidth = left.width ?? right.width ?? 0
        const blankHeight = left.height ?? right.height ?? 0

        const scale = typeof this.#zoom === 'number' && !isNaN(this.#zoom)
            ? this.#zoom
            : (this.#zoom === 'fit-width'
                ? (portrait || this.#center
                    ? width / (target.width ?? blankWidth)
                    : width / ((left.width ?? blankWidth) + (right.width ?? blankWidth)))
                : (portrait || this.#center
                    ? Math.min(
                        width / (target.width ?? blankWidth),
                        height / (target.height ?? blankHeight))
                    : Math.min(
                        width / ((left.width ?? blankWidth) + (right.width ?? blankWidth)),
                        height / Math.max(
                            left.height ?? blankHeight,
                            right.height ?? blankHeight)))
            ) || 1

        const transform = frame => {
            const { element, iframe, page = {}, width, height, blank, onZoom } = frame
            if (!iframe) return
            if (onZoom) onZoom({ doc: frame.iframe.contentDocument, scale })
            const iframeScale = onZoom ? scale : 1
            Object.assign(iframe.style, {
                width: `${page.width * iframeScale}px`,
                height: `${page.height * iframeScale}px`,
                margin: `${-page.y * scale}px 0 0 ${-page.x * scale}px`,
                transform: onZoom ? 'none' : `scale(${scale})`,
                transformOrigin: 'top left',
                display: blank ? 'none' : 'block',
            })
            Object.assign(element.style, {
                width: `${(width ?? blankWidth) * scale}px`,
                height: `${(height ?? blankHeight) * scale}px`,
                overflow: 'hidden',
                display: 'block',
                flexShrink: '0',
                marginBlock: 'auto',
            })
            if (portrait && frame !== target) {
                element.style.display = 'none'
            }
        }
        if (this.#center) {
            transform(right)
        } else {
            transform(left)
            transform(right)
        }
        // Maqros: nobody wants to look at the empty place beside the first page
        if (this.#left?.blank || this.#right?.blank) this.#seek(side)
    }
    // Maqros: a zoomed spread is wider than the window, and the asked page can lie outside of it
    #seek(side) {
        const page = { left: this.#left, right: this.#right }[side]?.element.getBoundingClientRect()
        if (!page?.width) return
        const box = this.getBoundingClientRect()
        const seen = Math.min(page.right, box.right) - Math.max(page.left, box.left)
        if (seen < Math.min(page.width, box.width) / 4) this.scrollLeft += page.left - box.left
    }
    async #showSpread({ left, right, center, side }) {
        // an iframe that is taken away never loads, so nobody may wait for it
        this.#drop?.()
        const dropped = new Promise(resolve => this.#drop = resolve)
        this.#root.replaceChildren()
        this.#left = null
        this.#right = null
        this.#center = null
        const frames = await Promise.race([dropped,
            Promise.all((center ? [center] : [left, right]).map(page => this.#createFrame(page)))])
        if (!frames) return false
        if (center) {
            this.#center = frames[0]
            this.#side = 'center'
            this.#render()
        } else {
            [this.#left, this.#right] = frames
            this.#side = this.#left.blank ? 'right'
                : this.#right.blank ? 'left' : side
            this.#render()
        }
        return true
    }
    #goLeft() {
        if (this.#center || this.#left?.blank) return
        if (this.#portrait && this.#left?.element?.style?.display === 'none') {
            this.#side = 'left'
            this.#render()
            this.#reportLocation('page')
            return true
        }
    }
    #goRight() {
        if (this.#center || this.#right?.blank) return
        if (this.#portrait && this.#right?.element?.style?.display === 'none') {
            this.#side = 'right'
            this.#render()
            this.#reportLocation('page')
            return true
        }
    }
    open(book) {
        this.book = book
        const { rendition } = book
        this.#index = -1 // Maqros: called again when a page turned out to be wide
        this.spread = rendition?.spread
        this.defaultViewport = rendition?.viewport

        const rtl = book.dir === 'rtl'
        const ltr = !rtl
        this.rtl = rtl

        if (rendition?.spread === 'none')
            this.#spreads = book.sections.map(section => ({ center: section }))
        else this.#spreads = book.sections.reduce((arr, section, i) => {
            const last = arr[arr.length - 1]
            const { pageSpread } = section
            const newSpread = () => {
                const spread = {}
                arr.push(spread)
                return spread
            }
            if (pageSpread === 'center') {
                const spread = last.center || last.left || last.right ? newSpread() : last // Maqros: also two wide pages in a row
                spread.center = section
            }
            else if (pageSpread === 'left') {
                const spread = last.center || last.left || ltr && i ? newSpread() : last
                spread.left = section
            }
            else if (pageSpread === 'right') {
                const spread = last.center || last.right || rtl && i ? newSpread() : last
                spread.right = section
            }
            else if (ltr) {
                if (last.center || last.right) newSpread().left = section
                else if (last.left || !i) last.right = section
                else last.left = section
            }
            else {
                if (last.center || last.left) newSpread().right = section
                else if (last.right || !i) last.left = section
                else last.right = section
            }
            return arr
        }, [{}])
    }
    get index() {
        const spread = this.#spreads[this.#index]
        const section = spread?.center ?? (this.#side === 'left'
            ? spread.left ?? spread.right : spread.right ?? spread.left)
        return this.book.sections.indexOf(section)
    }
    #reportLocation(reason) {
        this.dispatchEvent(new CustomEvent('relocate', { detail:
            { reason, range: null, index: this.index, fraction: 0, size: 1 } }))
    }
    getSpreadOf(section) {
        const spreads = this.#spreads
        for (let index = 0; index < spreads.length; index++) {
            const { left, right, center } = spreads[index]
            if (left === section) return { index, side: 'left' }
            if (right === section) return { index, side: 'right' }
            if (center === section) return { index, side: 'center' }
        }
    }
    async goToSpread(index, side, reason) {
        if (index < 0 || index > this.#spreads.length - 1) return
        if (index === this.#index) {
            this.#render(side)
            this.#seek(side)
            return
        }
        this.#index = index
        const turn = ++this.#turn
        const spread = this.#spreads[index]
        if (spread.center) {
            const index = this.book.sections.indexOf(spread.center)
            const src = await spread.center?.load?.()
            if (turn !== this.#turn || !await this.#showSpread({ center: { index, src } })) return
        } else {
            const indexL = this.book.sections.indexOf(spread.left)
            const indexR = this.book.sections.indexOf(spread.right)
            const srcL = await spread.left?.load?.()
            const srcR = await spread.right?.load?.()
            // Maqros: a picture over two pages stands alone, and only the opened picture says that it is so wide
            const wide = await this.#findWide(spread)
            if (turn !== this.#turn) return
            if (wide.length) {
                for (const page of wide) page.pageSpread = 'center'
                const section = spread[side] ?? spread.left ?? spread.right
                this.open(this.book)
                const found = this.getSpreadOf(section)
                return this.goToSpread(found.index, found.side, reason)
            }
            const left = { index: indexL, src: srcL }
            const right = { index: indexR, src: srcR }
            if (turn !== this.#turn || !await this.#showSpread({ left, right, side })) return
            this.#seek(side)
        }
        this.#reportLocation(reason)
    }
    async #findWide({ left, right }) {
        const pages = [left, right].filter(section => section?.getPictureSize && !section.pageSpread)
        const sizes = await Promise.all(pages.map(section => section.getPictureSize()))
        return pages.filter((_, i) => sizes[i].width > sizes[i].height)
    }
    async select(target) {
        await this.goTo(target)
        // TODO
    }
    async goTo(target) {
        const { book } = this
        const resolved = await target
        const section = book.sections[resolved.index]
        if (!section) return
        const { index, side } = this.getSpreadOf(section)
        await this.goToSpread(index, side)
    }
    async next() {
        const s = this.rtl ? this.#goLeft() : this.#goRight()
        if (!s) return this.goToSpread(this.#index + 1, this.rtl ? 'right' : 'left', 'page')
    }
    async prev() {
        const s = this.rtl ? this.#goRight() : this.#goLeft()
        if (!s) return this.goToSpread(this.#index - 1, this.rtl ? 'left' : 'right', 'page')
    }
    getContents() {
        return Array.from(this.#root.querySelectorAll('iframe'), frame => ({
            doc: frame.contentDocument,
            // TODO: index, overlayer
        }))
    }
    destroy() {
        this.#observer.unobserve(this)
    }
}

customElements.define('foliate-fxl', FixedLayout)
