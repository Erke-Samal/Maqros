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
    // Maqros: the pages on the screen and the ones beside them are open at once, number of the page -> its frame.
    // a frame can't be moved in the document without loading again, so every page has a layer of its own.
    // the layers of the open pages take no part in the layout, the others lie hidden over the window
    #frames = new Map()
    #shown = -1 // the spread on the screen, #index is the asked one
    #beside = {} // 1 = the next pages, -1 = the previous ones, if they are ready
    #x = 0 // how far the pages are moved to the side
    #slide // the running move
    #going // the turn that waits for this move
    #turn = 0 // number of the last asked spread, older ones that still load are dropped
    #layoutTurn = 0
    #waiting // timer
    canMove // (byFinger) => may the pages move by themselves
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
            position: relative;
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
        Promise.all([...this.#frames.values()].filter(({ ready }) => ready).map(async frame => {
            const box = await this.#cropBox(frame.index)
            if (crop === this.#crop) frame.box = box
        })).then(() => crop === this.#crop && this.#render())
    }
    async #cropBox(index) {
        return this.#crop?.(index).catch(() => null)
    }
    #createFrame() {
        const layer = document.createElement('div')
        const element = document.createElement('div')
        element.setAttribute('dir', 'ltr')
        element.setAttribute('part', 'page')
        const iframe = document.createElement('iframe')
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
        element.append(iframe)
        layer.append(element)
        const frame = { layer, element, iframe }
        this.#hide(frame)
        this.#root.append(layer)
        return frame
    }
    // Maqros: the frame of a page, it is loaded when it is not there. `loaded` gives false when nobody needs it any more
    #openFrame(section) {
        const index = this.book.sections.indexOf(section)
        const known = this.#frames.get(index)
        if (known) return known
        const frame = Object.assign(this.#createFrame(), { index })
        this.#frames.set(index, frame)
        const dropped = new Promise(resolve => frame.drop = () => resolve(false))
        frame.loaded = Promise.race([dropped, this.#loadFrame(frame, section)])
        frame.loaded.catch(() => this.#closeFrame(frame))
        return frame
    }
    async #loadFrame(frame, section) {
        const { iframe, index } = frame
        const option = await section.load?.()
        const src = typeof option === 'string' ? option : option?.src
        if (!src) return frame.ready = frame.blank = true
        let crop = this.#crop
        let box = this.#cropBox(index)
        const page = await safePage(src)
        await new Promise(resolve => {
            iframe.addEventListener('load', resolve, { once: true })
            iframe.src = page.url
        })
        page.free()
        const doc = iframe.contentDocument
        // a big picture is unpacked now and not when the page comes into the window
        await doc.querySelector('img')?.decode?.().catch(() => {})
        while (crop !== this.#crop) {
            crop = this.#crop
            box = this.#cropBox(index)
            await box
        }
        frame.box = await box
        if (this.#frames.get(index) !== frame) return false
        const { width, height } = getViewport(doc, this.defaultViewport)
        Object.assign(frame, {
            width: parseFloat(width),
            height: parseFloat(height),
            onZoom: typeof option === 'string' ? null : option.onZoom,
            ready: true,
        })
        this.dispatchEvent(new CustomEvent('load', { detail: { doc, index } }))
        return true
    }
    #closeFrame(frame) {
        if (this.#frames.get(frame.index) === frame) this.#frames.delete(frame.index)
        // an iframe that is taken away never loads, so nobody may wait for it
        frame.drop?.()
        frame.layer.remove()
    }
    #hide({ layer, element }) {
        layer.style.cssText = 'position: absolute; inset: 0; overflow: hidden; visibility: hidden; pointer-events: none'
        element.style.transform = ''
    }
    // gives every page of the spread its size. `drawn` = the pictures have this size too
    // onlySeen = the other page of the pair is left as it is, it can be the open one
    #resize({ left: leftFrame, right: rightFrame, center }, side, onlySeen) {
        const [left, right] = cropPair(leftFrame ?? {}, center ?? rightFrame ?? {})
        const target = side === 'left' ? left : right
        const { width, height } = this.getBoundingClientRect()
        const portrait = this.spread !== 'both' && this.spread !== 'portrait'
            && height > width
        const blankWidth = left.width ?? right.width ?? 0
        const blankHeight = left.height ?? right.height ?? 0

        const scale = typeof this.#zoom === 'number' && !isNaN(this.#zoom)
            ? this.#zoom
            : (this.#zoom === 'fit-width'
                ? (portrait || center
                    ? width / (target.width ?? blankWidth)
                    : width / ((left.width ?? blankWidth) + (right.width ?? blankWidth)))
                : (portrait || center
                    ? Math.min(
                        width / (target.width ?? blankWidth),
                        height / (target.height ?? blankHeight))
                    : Math.min(
                        width / ((left.width ?? blankWidth) + (right.width ?? blankWidth)),
                        height / Math.max(
                            left.height ?? blankHeight,
                            right.height ?? blankHeight)))
            ) || 1

        const pages = (center ? [right] : [left, right]).filter(({ iframe }) => iframe)
            .filter(frame => !onlySeen || !portrait || frame === target).map(frame => {
            const { index, element, iframe, page = {}, width, height, blank, onZoom } = frame
            const iframeScale = onZoom ? scale : 1
            Object.assign(iframe.style, {
                width: `${page.width * iframeScale}px`,
                height: `${page.height * iframeScale}px`,
                margin: `${-page.y * scale}px 0 0 ${-page.x * scale}px`,
                transform: onZoom ? 'none' : `scale(${scale})`,
                transformOrigin: 'top left',
                display: blank ? 'none' : 'block',
            })
            const size = { width: (width ?? blankWidth) * scale, height: (height ?? blankHeight) * scale }
            const seen = !portrait || frame === target
            Object.assign(element.style, {
                width: `${size.width}px`,
                height: `${size.height}px`,
                overflow: 'hidden',
                display: seen ? 'block' : 'none',
                flexShrink: '0',
                position: '',
                left: '',
                top: '',
                marginBlock: 'auto',
            })
            // Maqros: a page that has this size already is not drawn again
            const own = this.#frames.get(index)
            const sharp = scale * devicePixelRatio
            if (onZoom && own?.sharp !== sharp) {
                own.sharp = sharp
                own.drawn = Promise.resolve(onZoom({ doc: iframe.contentDocument, scale })).catch(e => {
                    console.warn(e)
                    if (own.sharp === sharp) own.sharp = null
                })
            }
            return { ...size, layer: frame.layer, element, drawn: own?.drawn }
        })
        return { portrait, pages, drawn: Promise.all(pages.map(({ drawn }) => drawn)) }
    }
    #render(side = this.#side) {
        if (!side) return
        this.#slide?.stop()
        if (this.#x) this.#setX(0)
        this.#layoutTurn++
        this.#beside = {}
        const open = [this.#left, this.#right, this.#center]
        for (const frame of this.#frames.values()) if (!open.includes(frame)) this.#hide(frame)
        for (const frame of open) if (frame) frame.layer.style.cssText = 'display: contents'
        const { portrait } = this.#resize({ left: this.#left, right: this.#right, center: this.#center }, side)
        this.#portrait = portrait
        // Maqros: nobody wants to look at the empty place beside the first page
        if (this.#left?.blank || this.#right?.blank) this.#seek(side)
        this.#prepare()
    }
    // Maqros: puts pages that are not open yet at the place where they will stand, still hidden
    #place({ frames, side }, dir) {
        const { clientWidth, clientHeight } = this
        const { pages, drawn } = this.#resize(frames, side, true)
        let x = Math.max(0, (clientWidth - pages.reduce((sum, { width }) => sum + width, 0)) / 2)
        for (const { layer, element, width, height } of pages) {
            this.#hide({ layer, element })
            const rest = clientHeight - height
            // back to a high page: its end is seen first
            const top = rest > 0 ? rest / 2 : dir < 0 ? rest : 0
            Object.assign(element.style, { position: 'absolute', left: `${x}px`, top: `${top}px`, marginBlock: '0' })
            x += width
        }
        return { drawn, layers: pages.map(({ layer }) => layer) }
    }
    // the pages beside the open ones are loaded and drawn while the reader reads
    #prepare() {
        clearTimeout(this.#waiting)
        this.#waiting = setTimeout(async () => {
            if (this.#shown !== this.#index || this.#slide) return
            const turn = this.#turn
            const layoutTurn = this.#layoutTurn
            const isOld = () => turn !== this.#turn || layoutTurn !== this.#layoutTurn
            // very big pictures of pages that maybe nobody opens would only take memory
            if (!(this.#zoom > 2)) for (const dir of [1, -1]) {
                const place = this.#neighbour(dir)
                const spread = place && await this.#load(place).catch(() => null)
                if (isOld()) return
                if (!spread?.frames) continue
                const { drawn, layers } = this.#place(spread, dir)
                await drawn
                if (isOld()) return
                this.#beside[dir] = { ...place, layers }
            }
            this.#dropFar()
        }, 80)
    }
    #dropFar() {
        const near = [this.#left, this.#right, this.#center]
        for (const spread of this.#spreads.slice(Math.max(0, this.#index - 1), this.#index + 2))
            for (const section of Object.values(spread)) near.push(this.#frames.get(this.book.sections.indexOf(section)))
        for (const frame of [...this.#frames.values()]) if (!near.includes(frame)) this.#closeFrame(frame)
    }
    // where the next (1) or the previous (-1) page is
    #neighbour(dir) {
        const [from, to] = (dir > 0) === !this.rtl ? ['left', 'right'] : ['right', 'left']
        if (this.#portrait && this.#shown === this.#index && this.#side === from && this.#spreads[this.#index]?.[to])
            return { index: this.#index, side: to }
        const index = this.#index + dir
        const spread = this.#spreads[index]
        return spread ? { index, side: spread.center ? 'center' : spread[from] ? from : to } : null
    }
    // how the pages move when the book goes on or back, and the other way round
    #sideOf(dir) {
        return this.rtl ? dir : -dir
    }
    // what is seen of the open spread
    #seen() {
        const frames = this.#portrait && !this.#center
            ? [this.#side === 'left' ? this.#left : this.#right] : [this.#left, this.#right, this.#center]
        return frames.filter(frame => frame).map(({ element }) => element)
    }
    #setX(x) {
        const width = this.clientWidth
        if (x && !this.#x) {
            this.style.overflow = 'hidden' // pages at the side are not a place to scroll to
            for (const { layers } of Object.values(this.#beside)) for (const layer of layers)
                Object.assign(layer.style, { inset: 'auto', left: `${this.scrollLeft}px`, top: `${this.scrollTop}px`,
                    width: `${width}px`, height: `${this.clientHeight}px` })
        }
        this.#x = x
        const at = x ? `translateX(${x}px)` : ''
        for (const element of this.#seen()) element.style.transform = at
        for (const [dir, { layers }] of Object.entries(this.#beside)) for (const layer of layers) {
            const side = this.#sideOf(dir)
            layer.style.visibility = x * side > 0 ? 'visible' : 'hidden'
            layer.style.transform = `translateX(${x - side * width}px)`
        }
        if (!x) this.style.overflow = ''
    }
    // the move is done by the graphics card
    #move(x) {
        const width = this.clientWidth
        const from = this.#x
        const moved = [
            ...this.#seen().map(element => [element, 0]),
            ...Object.entries(this.#beside).flatMap(([dir, { layers }]) => layers.map(layer => [layer, -this.#sideOf(dir) * width])),
        ]
        const duration = 110 + 150 * Math.min(1, Math.abs(x - from) / width)
        const last = x || Math.sign(from) / 100 // they stay visible until the end
        this.#setX(last)
        const moves = moved.map(([element, at]) => element.animate(
            [{ transform: `translateX(${at + from}px)` }, { transform: `translateX(${at + x}px)` }],
            { duration, easing: 'cubic-bezier(0.25, 0.6, 0.3, 1)' }))
        const slide = this.#slide = {}
        slide.done = new Promise(resolve => {
            slide.stop = () => {
                if (this.#slide !== slide) return
                this.#slide = null
                clearTimeout(late)
                for (const move of moves) move.cancel()
                if (!x) this.#setX(0)
                resolve()
            }
            const late = setTimeout(slide.stop, duration + 100)
            Promise.all(moves.map(move => move.finished)).then(slide.stop, () => {})
        })
        return slide.done
    }
    // a finger moves the pages. smooth = it is gone, and they go on by themselves
    async drag(x, smooth) {
        this.#slide?.stop()
        if (x && !this.#neighbour(x * this.#sideOf(1) > 0 ? 1 : -1)) x /= 4 // the book ends here
        if (x === this.#x) return
        if (smooth && this.canMove?.(true) && !document.hidden) await this.#move(x)
        else this.#setX(x)
        if (!this.#x) this.#prepare()
    }
    // a new finger does not wait for the last page
    hurry() {
        this.#slide?.stop()
    }
    // Maqros: a zoomed spread is wider than the window, and the asked page can lie outside of it
    #seek(side) {
        const page = { left: this.#left, right: this.#right }[side]?.element.getBoundingClientRect()
        if (!page?.width) return
        const box = this.getBoundingClientRect()
        const seen = Math.min(page.right, box.right) - Math.max(page.left, box.left)
        if (seen < Math.min(page.width, box.width) / 4) this.scrollLeft += page.left - box.left
    }
    open(book) {
        this.book = book
        const { rendition } = book
        this.#index = this.#shown = -1 // Maqros: called again when a page turned out to be wide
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
    // Maqros: opens the pages of a place, the old ones stay on the screen meanwhile
    async #load({ index, side }) {
        const spread = this.#spreads[index]
        const opened = Object.entries(spread).map(([name, section]) => [name, this.#openFrame(section)])
        // a picture over two pages stands alone, and only the opened picture says that it is so wide
        const [wide, ...loaded] = await Promise.all([this.#findWide(spread), ...opened.map(([, { loaded }]) => loaded)])
        if (loaded.includes(false)) return null
        if (wide.length) return { wide }
        return { frames: Object.fromEntries(opened), side }
    }
    async goToSpread(index, side, reason, dir = 0) {
        if (index < 0 || index > this.#spreads.length - 1) return
        const isNew = index !== this.#shown
        if (!isNew && index === this.#index && side === this.#side) {
            this.#seek(side)
            return
        }
        const turn = ++this.#turn
        this.#index = index
        const beside = this.#beside[dir]
        const isBeside = beside?.index === index && beside.side === side
        const spread = await this.#load({ index, side })
        if (turn !== this.#turn || !spread) return
        if (spread.wide) {
            const { left, right } = this.#spreads[index]
            const section = this.#spreads[index][side] ?? left ?? right
            for (const page of spread.wide) page.pageSpread = 'center'
            this.open(this.book)
            const found = this.getSpreadOf(section)
            return this.goToSpread(found.index, found.side, reason, dir)
        }
        if (spread.frames.center) spread.side = 'center'
        else if (!spread.frames[spread.side]) spread.side = spread.frames.left ? 'left' : 'right'
        const width = this.clientWidth
        const way = this.#sideOf(dir)
        const isOpen = !isNew && !this.#portrait
            || Object.values(spread.frames).some(frame => isNew && [this.#left, this.#right, this.#center].includes(frame))
        if (!isBeside && !isOpen) {
            const { drawn, layers } = this.#place(spread, dir)
            await Promise.race([drawn, new Promise(resolve => setTimeout(resolve, 3000))])
            if (turn !== this.#turn) return
            // the finger has moved the old page away already
            if (dir && !this.#x) this.#beside[dir] = { index, side, layers }
        }
        if (dir && !isOpen && !this.#x && this.#shown >= 0 && !document.hidden && this.canMove?.(false)) {
            await this.#move(way * width)
            if (turn !== this.#turn) return
        }
        const x = !this.#x || !dir ? 0 : this.#beside[dir] ? this.#x - way * width : -way * width
        this.#setX(0)
        this.#show(spread, index)
        if (isNew) this.scrollTo(0, 0)
        this.#seek(spread.side)
        if (Math.abs(x) > 1) this.#setX(x)
        this.#reportLocation(reason)
    }
    #show({ frames: { left, right, center }, side }, index) {
        for (const frame of [this.#left, this.#right]) if (frame?.empty) frame.layer.remove()
        // a missing page of a pair is an empty place
        const empty = () => Object.assign(this.#createFrame(), { blank: true, empty: true })
        this.#left = center ? null : left ?? empty()
        this.#right = center ? null : right ?? empty()
        this.#center = center ?? null
        this.#side = side
        this.#shown = index
        this.#render()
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
    async #step(dir) {
        // Maqros: the next key ends the move of the last page, so no key is lost
        if (this.#slide && this.#going) {
            this.#slide.stop()
            await this.#going
        }
        const place = this.#neighbour(dir)
        if (!place) return
        const going = this.#going = this.goToSpread(place.index, place.side, 'page', dir)
        try {
            await going
        } finally {
            if (this.#going === going) this.#going = null
        }
    }
    next() {
        return this.#step(1)
    }
    prev() {
        return this.#step(-1)
    }
    // Maqros: only the open pages, not the ones that wait beside them. on a phone the other page of the pair
    // waits too, hidden at the same place
    getContents() {
        const open = [this.#left, this.#right, this.#center].filter(frame => frame)
        const seen = open.filter(({ layer }) => layer?.style.visibility !== 'hidden')
        return (seen.length ? seen : open).map(({ iframe }) => ({
            doc: iframe.contentDocument,
            // TODO: index, overlayer
        }))
    }
    destroy() {
        this.#observer.unobserve(this)
        clearTimeout(this.#waiting)
        this.#slide?.stop()
        this.#turn++
        for (const frame of [...this.#frames.values()]) this.#closeFrame(frame)
    }
}

customElements.define('foliate-fxl', FixedLayout)
