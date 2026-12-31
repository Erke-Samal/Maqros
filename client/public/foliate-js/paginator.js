import { safePage } from '../safe-page.js' // Maqros
import { isHidden, toShown } from '../translated.js' // Maqros
const debounce = (f, wait, immediate) => {
    let timeout
    return (...args) => {
        const later = () => {
            timeout = null
            if (!immediate) f(...args)
        }
        const callNow = immediate && !timeout
        if (timeout) clearTimeout(timeout)
        timeout = setTimeout(later, wait)
        if (callNow) f(...args)
    }
}

const lerp = (min, max, x) => x * (max - min) + min
// Maqros: the move begins with the speed `m` of the finger (1 = even) and comes softly to its place
const glide = m => x => m * x * (1 - x) ** 2 + x * x * (3 - 2 * x)
// Maqros: `stop` ends the move at once at its last place, a finger or the next key does not wait for it
const animate = (a, b, duration, ease, render) => {
    let stop
    const done = new Promise(resolve => {
        let start, over
        // no frames are drawn for a hidden window
        const late = setTimeout(() => stop(), duration + 150)
        stop = () => {
            if (over) return
            over = true
            clearTimeout(late)
            render(b)
            resolve()
        }
        const step = now => {
            if (over) return
            start ??= now
            const fraction = Math.min(1, (now - start) / duration)
            if (fraction === 1 || document.hidden) return stop()
            render(lerp(a, b, ease(fraction)))
            requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
    })
    return { done, stop }
}

// collapsed range doesn't return client rects sometimes (or always?)
// try make get a non-collapsed range or element
const uncollapse = range => {
    if (!range?.collapsed) return range
    const { endOffset, endContainer } = range
    if (endContainer.nodeType === 1) {
        const node = endContainer.childNodes[endOffset]
        if (node?.nodeType === 1) return node
        return endContainer
    }
    if (endOffset + 1 < endContainer.length) range.setEnd(endContainer, endOffset + 1)
    else if (endOffset > 1) range.setStart(endContainer, endOffset - 1)
    else return endContainer.parentNode
    return range
}

const makeRange = (doc, node, start, end = start) => {
    const range = doc.createRange()
    range.setStart(node, start)
    range.setEnd(node, end)
    return range
}

// use binary search to find an offset value in a text node
const bisectNode = (doc, node, cb, start = 0, end = node.nodeValue.length) => {
    if (end - start === 1) {
        const result = cb(makeRange(doc, node, start), makeRange(doc, node, end))
        return result < 0 ? start : end
    }
    const mid = Math.floor(start + (end - start) / 2)
    const result = cb(makeRange(doc, node, start, mid), makeRange(doc, node, mid, end))
    return result < 0 ? bisectNode(doc, node, cb, start, mid)
        : result > 0 ? bisectNode(doc, node, cb, mid, end) : mid
}

const { SHOW_ELEMENT, SHOW_TEXT, SHOW_CDATA_SECTION,
    FILTER_ACCEPT, FILTER_REJECT, FILTER_SKIP } = NodeFilter

const filter = SHOW_ELEMENT | SHOW_TEXT | SHOW_CDATA_SECTION

// needed cause there seems to be a bug in `getBoundingClientRect()` in Firefox
// where it fails to include rects that have zero width and non-zero height
// (CSSOM spec says "rectangles [...] of which the height or width is not zero")
// which makes the visible range include an extra space at column boundaries
const getBoundingClientRect = target => {
    let top = Infinity, right = -Infinity, left = Infinity, bottom = -Infinity
    for (const rect of target.getClientRects()) {
        left = Math.min(left, rect.left)
        top = Math.min(top, rect.top)
        right = Math.max(right, rect.right)
        bottom = Math.max(bottom, rect.bottom)
    }
    return new DOMRect(left, top, right - left, bottom - top)
}

const getVisibleRange = (doc, start, end, mapRect) => {
    // first get all visible nodes
    const acceptNode = node => {
        const name = node.localName?.toLowerCase()
        // ignore all scripts, styles, and their children
        if (name === 'script' || name === 'style' || isHidden(node)) return FILTER_REJECT // Maqros: hidden
        if (node.nodeType === 1) {
            const { left, right } = mapRect(node.getBoundingClientRect())
            // no need to check child nodes if it's completely out of view
            if (right < start || left > end) return FILTER_REJECT
            // elements must be completely in view to be considered visible
            // because you can't specify offsets for elements
            if (left >= start && right <= end) return FILTER_ACCEPT
            // TODO: it should probably allow elements that do not contain text
            // because they can exceed the whole viewport in both directions
            // especially in scrolled mode
        } else {
            // ignore empty text nodes
            if (!node.nodeValue?.trim()) return FILTER_SKIP
            // create range to get rect
            const range = doc.createRange()
            range.selectNodeContents(node)
            const { left, right } = mapRect(range.getBoundingClientRect())
            // it's visible if any part of it is in view
            if (right >= start && left <= end) return FILTER_ACCEPT
        }
        return FILTER_SKIP
    }
    const walker = doc.createTreeWalker(doc.body, filter, { acceptNode })
    const nodes = []
    for (let node = walker.nextNode(); node; node = walker.nextNode())
        nodes.push(node)

    // we're only interested in the first and last visible nodes
    const from = nodes[0] ?? doc.body
    const to = nodes[nodes.length - 1] ?? from

    // find the offset at which visibility changes
    const startOffset = from.nodeType === 1 ? 0
        : bisectNode(doc, from, (a, b) => {
            const p = mapRect(getBoundingClientRect(a))
            const q = mapRect(getBoundingClientRect(b))
            if (p.right < start && q.left > start) return 0
            return q.left > start ? -1 : 1
        })
    const endOffset = to.nodeType === 1 ? 0
        : bisectNode(doc, to, (a, b) => {
            const p = mapRect(getBoundingClientRect(a))
            const q = mapRect(getBoundingClientRect(b))
            if (p.right < end && q.left > end) return 0
            return q.left > end ? -1 : 1
        })

    const range = doc.createRange()
    range.setStart(from, startOffset)
    range.setEnd(to, endOffset)
    return range
}

const selectionIsBackward = sel => {
    const range = document.createRange()
    range.setStart(sel.anchorNode, sel.anchorOffset)
    range.setEnd(sel.focusNode, sel.focusOffset)
    return range.collapsed
}

const setSelectionTo = (target, collapse) => {
    let range
    if (target.startContainer) range = target.cloneRange()
    else if (target.nodeType) {
        range = document.createRange()
        range.selectNode(target)
    }
    if (range) {
        const sel = range.startContainer.ownerDocument.defaultView.getSelection()
        if (sel) {
            sel.removeAllRanges()
            if (collapse === -1) range.collapse(true)
            else if (collapse === 1) range.collapse()
            sel.addRange(range)
        }
    }
}

const getDirection = doc => {
    const { defaultView } = doc
    const { writingMode, direction } = defaultView.getComputedStyle(doc.body)
    const vertical = writingMode === 'vertical-rl'
        || writingMode === 'vertical-lr'
    const rtl = doc.body.dir === 'rtl'
        || direction === 'rtl'
        || doc.documentElement.dir === 'rtl'
    return { vertical, rtl }
}

const getBackground = doc => {
    const bodyStyle = doc.defaultView.getComputedStyle(doc.body)
    return bodyStyle.backgroundColor === 'rgba(0, 0, 0, 0)'
        && bodyStyle.backgroundImage === 'none'
        ? doc.defaultView.getComputedStyle(doc.documentElement).background
        : bodyStyle.background
}

const makeMarginals = (length, part) => Array.from({ length }, () => {
    const div = document.createElement('div')
    const child = document.createElement('div')
    div.append(child)
    child.setAttribute('part', part)
    return div
})

// Maqros: a picture that almost fits goes to the next page and leaves a hole. it gets a little smaller instead
const SMALLEST_FIT = 0.5
const fitPictures = (doc, size, bottom) => {
    const column = rect => Math.floor((rect.left + 1) / size)
    for (const el of doc.body.querySelectorAll('img')) {
        const rect = el.getBoundingClientRect()
        if (rect.height < bottom / 4 || rect.width < 1) continue
        let block = el.closest('figure') ?? el
        while (block !== doc.body && !block.previousElementSibling) block = block.parentElement
        // text on the same line: the picture is a part of it
        if (block === doc.body || Array.from(el.parentNode.childNodes).some(node => node.nodeType === 3 && node.data.trim())) continue
        const before = Array.from(block.previousElementSibling.getClientRects()).pop()
        if (!before || column(before) !== column(rect) - 1) continue
        const own = Array.from(block.getClientRects())
        if (own.length !== 1) continue
        const { marginTop } = doc.defaultView.getComputedStyle(block)
        const { marginBottom } = doc.defaultView.getComputedStyle(block.previousElementSibling)
        const gap = Math.max(parseFloat(marginTop) || 0, parseFloat(marginBottom) || 0)
        const room = Math.floor(bottom - before.bottom - gap - (own[0].height - rect.height)) - 1
        if (room < rect.height * SMALLEST_FIT || room >= rect.height) continue
        const old = el.style.getPropertyValue('max-height')
        setStylesImportant(el, { 'max-height': `${room}px` })
        // it did not help: the picture stays as it was
        if (column(el.getBoundingClientRect()) !== column(before)) setStylesImportant(el, { 'max-height': old })
    }
}

const setStylesImportant = (el, styles) => {
    const { style } = el
    for (const [k, v] of Object.entries(styles)) style.setProperty(k, v, 'important')
}

// Maqros: a chapter that asks for a new page already has one. WebKit gives it an empty column before the title
const removeFirstBreak = doc => {
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType === 3) {
            if (node.data.trim()) return
            continue
        }
        if (/^(img|svg|video|hr|table)$/i.test(node.localName)) return
        if (!/^(auto|avoid)/.test(doc.defaultView.getComputedStyle(node).breakBefore))
            setStylesImportant(node, { 'break-before': 'auto' })
    }
}

class View {
    #observer = new ResizeObserver(() => this.expand())
    #element = document.createElement('div')
    #iframe = document.createElement('iframe')
    #contentRange = document.createRange()
    #overlayer
    #vertical = false
    #rtl = false
    #column = true
    #size
    #layout = null // Maqros: no size yet
    constructor({ container, onExpand }) {
        this.container = container
        this.onExpand = onExpand
        this.#iframe.setAttribute('part', 'filter')
        this.#element.append(this.#iframe)
        Object.assign(this.#element.style, {
            boxSizing: 'content-box',
            position: 'relative',
            overflow: 'hidden',
            flex: '0 0 auto',
            width: '100%', height: '100%',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
        })
        Object.assign(this.#iframe.style, {
            overflow: 'hidden',
            border: '0',
            display: 'none',
            width: '100%', height: '100%',
        })
        // `allow-scripts` is needed for events because of WebKit bug
        // https://bugs.webkit.org/show_bug.cgi?id=218086
        this.#iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts')
        this.#iframe.setAttribute('scrolling', 'no')
    }
    get element() {
        return this.#element
    }
    get document() {
        return this.#iframe.contentDocument
    }
    async load(src, afterLoad, beforeRender) {
        if (typeof src !== 'string') throw new Error(`${src} is not string`)
        const page = await safePage(src) // Maqros
        return new Promise(resolve => {
            this.#iframe.addEventListener('load', () => {
                page.free()
                const doc = this.document
                afterLoad?.(doc)

                // it needs to be visible for Firefox to get computed style
                this.#iframe.style.display = 'block'
                const { vertical, rtl } = getDirection(doc)
                const background = getBackground(doc)
                removeFirstBreak(doc) // Maqros
                this.#iframe.style.display = 'none'

                this.#vertical = vertical
                this.#rtl = rtl

                this.#contentRange.selectNodeContents(doc.body)
                const layout = beforeRender?.({ vertical, rtl, background })
                this.#iframe.style.display = 'block'
                this.render(layout)
                this.#observer.observe(doc.body)

                // the resize observer above doesn't work in Firefox
                // (see https://bugzilla.mozilla.org/show_bug.cgi?id=1832939)
                // until the bug is fixed we can at least account for font load
                doc.fonts.ready.then(() => this.refit())

                resolve()
            }, { once: true })
            this.#iframe.src = page.url
        })
    }
    render(layout) {
        // the page can be gone before the book is closed: its frame has no document then
        if (!layout || !this.document) return
        this.#column = layout.flow !== 'scrolled'
        this.#layout = layout
        if (this.#column) this.columnize(layout)
        else this.scrolled(layout)
    }
    scrolled({ gap, columnWidth }) {
        const vertical = this.#vertical
        const doc = this.document
        setStylesImportant(doc.documentElement, {
            'box-sizing': 'border-box',
            'padding': vertical ? `${gap}px 0` : `0 ${gap}px`,
            'column-width': 'auto',
            'height': 'auto',
            'width': 'auto',
        })
        setStylesImportant(doc.body, {
            [vertical ? 'max-height' : 'max-width']: `${columnWidth}px`,
            'margin': 'auto',
        })
        this.setImageSize()
        this.expand()
    }
    columnize({ width, height, gap, columnWidth }) {
        const vertical = this.#vertical
        this.#size = vertical ? height : width

        const doc = this.document
        setStylesImportant(doc.documentElement, {
            'box-sizing': 'border-box',
            'column-width': `${Math.trunc(columnWidth)}px`,
            'column-gap': `${gap}px`,
            'column-fill': 'auto',
            ...(vertical
                ? { 'width': `${width}px` }
                : { 'height': `${height}px` }),
            'padding': vertical ? `${gap / 2}px 0` : `0 ${gap / 2}px`,
            'overflow': 'hidden',
            // force wrap long words
            'overflow-wrap': 'break-word',
            // reset some potentially problematic props
            'position': 'static', 'border': '0', 'margin': '0',
            'max-height': 'none', 'max-width': 'none',
            'min-height': 'none', 'min-width': 'none',
            // fix glyph clipping in WebKit
            '-webkit-line-box-contain': 'block glyphs replaced',
        })
        setStylesImportant(doc.body, {
            'max-height': 'none',
            'max-width': 'none',
            'margin': '0',
        })
        this.refit()
    }
    // Maqros: other letters move the pictures, so their room is counted again
    refit() {
        if (!this.#layout || !this.document) return
        this.setImageSize()
        const { width, height, gap, columnWidth } = this.#layout
        const columns = Math.max(1, Math.round(width / (columnWidth + gap)))
        if (this.#column && !this.#vertical && !this.#rtl) fitPictures(this.document, width / columns, height)
        this.expand()
    }
    setImageSize() {
        const { width, height, margin } = this.#layout
        const vertical = this.#vertical
        const doc = this.document
        for (const el of doc.body.querySelectorAll('img, svg, video')) {
            // preserve max size if they are already set
            const { maxHeight, maxWidth } = doc.defaultView.getComputedStyle(el)
            setStylesImportant(el, {
                'max-height': vertical
                    ? (maxHeight !== 'none' && maxHeight !== '0px' ? maxHeight : '100%')
                    : `${height - margin * 2}px`,
                'max-width': vertical
                    ? `${width - margin * 2}px`
                    : (maxWidth !== 'none' && maxWidth !== '0px' ? maxWidth : '100%'),
                'object-fit': 'contain',
                'page-break-inside': 'avoid',
                'break-inside': 'avoid',
                'box-sizing': 'border-box',
            })
        }
    }
    expand() {
        // Maqros: a chapter that waits for its turn, or is already gone
        if (!this.#layout || !this.document) return
        const { documentElement } = this.document
        if (this.#column) {
            const side = this.#vertical ? 'height' : 'width'
            const otherSide = this.#vertical ? 'width' : 'height'
            const contentRect = this.#contentRange.getBoundingClientRect()
            const rootRect = documentElement.getBoundingClientRect()
            // offset caused by column break at the start of the page
            // which seem to be supported only by WebKit and only for horizontal writing
            const contentStart = this.#vertical ? 0
                : this.#rtl ? rootRect.right - contentRect.right : contentRect.left - rootRect.left
            const contentSize = contentStart + contentRect[side]
            const pageCount = Math.ceil(contentSize / this.#size)
            const expandedSize = pageCount * this.#size
            this.pages = pageCount // Maqros
            this.#element.style.padding = '0'
            this.#iframe.style[side] = `${expandedSize}px`
            this.#element.style[side] = `${expandedSize + this.#size * 2}px`
            this.#iframe.style[otherSide] = '100%'
            this.#element.style[otherSide] = '100%'
            documentElement.style[side] = `${this.#size}px`
            if (this.#overlayer) {
                this.#overlayer.element.style.margin = '0'
                this.#overlayer.element.style.left = this.#vertical ? '0' : `${this.#size}px`
                this.#overlayer.element.style.top = this.#vertical ? `${this.#size}px` : '0'
                this.#overlayer.element.style[side] = `${expandedSize}px`
                this.#overlayer.redraw()
            }
        } else {
            const side = this.#vertical ? 'width' : 'height'
            const otherSide = this.#vertical ? 'height' : 'width'
            const contentSize = documentElement.getBoundingClientRect()[side]
            const expandedSize = contentSize
            const { margin } = this.#layout
            const padding = this.#vertical ? `0 ${margin}px` : `${margin}px 0`
            this.#element.style.padding = padding
            this.#iframe.style[side] = `${expandedSize}px`
            this.#element.style[side] = `${expandedSize}px`
            this.#iframe.style[otherSide] = '100%'
            this.#element.style[otherSide] = '100%'
            if (this.#overlayer) {
                this.#overlayer.element.style.margin = padding
                this.#overlayer.element.style.left = '0'
                this.#overlayer.element.style.top = '0'
                this.#overlayer.element.style[side] = `${expandedSize}px`
                this.#overlayer.redraw()
            }
        }
        this.onExpand()
    }
    set overlayer(overlayer) {
        this.#overlayer = overlayer
        this.#element.append(overlayer.element)
    }
    get overlayer() {
        return this.#overlayer
    }
    destroy() {
        if (this.document) this.#observer.unobserve(this.document.body)
    }
}

// NOTE: everything here assumes the so-called "negative scroll type" for RTL
export class Paginator extends HTMLElement {
    static observedAttributes = [
        'flow', 'gap', 'margin',
        'max-inline-size', 'max-block-size', 'max-column-count',
    ]
    #root = this.attachShadow({ mode: 'closed' })
    #observer = new ResizeObserver(() => this.render())
    #top
    #background
    #container
    #header
    #footer
    #view
    #vertical = false
    #rtl = false
    #margin = 0
    #index = -1
    #anchor = 0 // anchor view to a fraction (0-1), Range, or Element
    #justAnchored = false
    #locked = false // while true, prevent any further navigation
    #styles
    #styleMap = new WeakMap()
    // Maqros: the open chapter and the ones beside it, index -> chapter. they are loaded before they are needed:
    // then their first page is seen while the finger moves, and nothing blinks between two chapters
    #chapters = new Map()
    #goal = -1 // the chapter that is asked for now
    #turn = 0 // number of the last jump, older ones that still load are dropped
    #waiting // timer
    #growing // the chapter that is being added to the long page
    #layout
    #slide // the running move of the page
    #turning // the running turn of the page
    swiped // Maqros: (moved, speed, width) => -1, 0 or 1, see reader/swipe.js
    speedOf
    canMove // (byFinger) => may the page move by itself
    #mediaQuery = matchMedia('(prefers-color-scheme: dark)')
    #mediaQueryListener
    #scrollBounds
    #movedAt // Maqros
    #scrolledAt = 0 // by the reader
    #putAt = 0 // where the program itself has scrolled to
    #top0 = 0 // where the open chapter starts in the long page of the "scrolled" flow
    #edge = 0 // the finger went down at the end (1) or at the start (-1) of all that can be scrolled
    #touchState
    #from // where the finger went down
    #touchScrolled
    #pushed = 0 // Maqros: how fast the finger has left the page, px in a millisecond
    #lastVisibleRange
    constructor() {
        super()
        this.#root.innerHTML = `<style>
        :host {
            display: block;
            container-type: size;
        }
        :host, #top {
            box-sizing: border-box;
            position: relative;
            overflow: hidden;
            width: 100%;
            height: 100%;
        }
        #top {
            --_gap: 7%;
            --_margin: 48px;
            --_max-inline-size: 720px;
            --_max-block-size: 1440px;
            --_max-column-count: 2;
            --_max-column-count-portrait: 1;
            --_max-column-count-spread: var(--_max-column-count);
            --_half-gap: calc(var(--_gap) / 2);
            --_max-width: calc(var(--_max-inline-size) * var(--_max-column-count-spread));
            --_max-height: var(--_max-block-size);
            display: grid;
            grid-template-columns:
                minmax(var(--_half-gap), 1fr)
                var(--_half-gap)
                minmax(0, calc(var(--_max-width) - var(--_gap)))
                var(--_half-gap)
                minmax(var(--_half-gap), 1fr);
            grid-template-rows:
                minmax(var(--_margin), 1fr)
                minmax(0, var(--_max-height))
                minmax(var(--_margin), 1fr);
            /* Maqros: a phone has no place to give away */
            @media (max-width: 600px) {
                & { --_margin: 28px; }
            }
            &.vertical {
                --_max-column-count-spread: var(--_max-column-count-portrait);
                --_max-width: var(--_max-block-size);
                --_max-height: calc(var(--_max-inline-size) * var(--_max-column-count-spread));
            }
            @container (orientation: portrait) {
                & {
                    --_max-column-count-spread: var(--_max-column-count-portrait);
                }
                &.vertical {
                    --_max-column-count-spread: var(--_max-column-count);
                }
            }
        }
        #background {
            grid-column: 1 / -1;
            grid-row: 1 / -1;
        }
        #container {
            grid-column: 2 / 5;
            grid-row: 2;
            position: relative;
            overflow: hidden;
        }
        :host([flow="scrolled"]) #container {
            grid-column: 1 / -1;
            grid-row: 1 / -1;
            overflow: auto;
            overflow-anchor: none; /* Maqros: #keepPlace does it, also where the browser can't */
        }
        /* Maqros: the chapters lie one under another, a frame can't be moved in the page without loading it again */
        :host([flow="scrolled"][dir="ltr"]) #container {
            display: flex;
            flex-direction: column;
        }
        #header {
            grid-column: 3 / 4;
            grid-row: 1;
        }
        #footer {
            grid-column: 3 / 4;
            grid-row: 3;
            align-self: end;
        }
        #header, #footer {
            display: grid;
            height: var(--_margin);
        }
        :is(#header, #footer) > * {
            display: flex;
            align-items: center;
            min-width: 0;
        }
        :is(#header, #footer) > * > * {
            width: 100%;
            overflow: hidden;
            white-space: nowrap;
            text-overflow: ellipsis;
            text-align: center;
            font-size: .75em;
            opacity: .6;
        }
        </style>
        <div id="top">
            <div id="background" part="filter"></div>
            <div id="header"></div>
            <div id="container"></div>
            <div id="footer"></div>
        </div>
        `

        this.#top = this.#root.getElementById('top')
        this.#background = this.#root.getElementById('background')
        this.#container = this.#root.getElementById('container')
        this.#header = this.#root.getElementById('header')
        this.#footer = this.#root.getElementById('footer')

        this.#observer.observe(this.#container)
        let told = 0
        this.#container.addEventListener('scroll', () => {
            this.#follow() // Maqros
            this.dispatchEvent(new Event('scroll'))
            // Maqros: a long scroll never rests, the place in the book must be known on the way too
            const now = performance.now()
            if (this.scrolled && !this.#justAnchored && this.#view && now - this.#scrolledAt < 100 && now - told > 500) {
                told = now
                this.#afterScroll('scroll')
            }
        })
        this.#container.addEventListener('scroll', debounce(() => {
            if (this.scrolled) {
                if (this.#justAnchored) this.#justAnchored = false
                else this.#afterScroll('scroll')
            }
        }, 250))

        const opts = { passive: false }
        this.addEventListener('touchstart', this.#onTouchStart.bind(this), opts)
        this.addEventListener('touchmove', this.#onTouchMove.bind(this), opts)
        this.addEventListener('touchend', this.#onTouchEnd.bind(this))
        this.addEventListener('touchcancel', this.#onTouchEnd.bind(this)) // Maqros
        this.addEventListener('load', ({ detail: { doc } }) => {
            doc.addEventListener('touchstart', this.#onTouchStart.bind(this), opts)
            doc.addEventListener('touchmove', this.#onTouchMove.bind(this), opts)
            doc.addEventListener('touchend', this.#onTouchEnd.bind(this))
            doc.addEventListener('touchcancel', this.#onTouchEnd.bind(this)) // Maqros
        })

        this.addEventListener('relocate', ({ detail }) => {
            if (detail.reason === 'selection') setSelectionTo(this.#anchor, 0)
            else if (detail.reason === 'navigation') {
                if (this.#anchor === 1) setSelectionTo(detail.range, 1)
                else if (typeof this.#anchor === 'number')
                    setSelectionTo(detail.range, -1)
                else setSelectionTo(this.#anchor, -1)
            }
        })
        const checkPointerSelection = debounce((range, sel) => {
            if (!sel.rangeCount) return
            const selRange = sel.getRangeAt(0)
            const backward = selectionIsBackward(sel)
            if (backward && selRange.compareBoundaryPoints(Range.START_TO_START, range) < 0)
                this.prev()
            else if (!backward && selRange.compareBoundaryPoints(Range.END_TO_END, range) > 0)
                this.next()
        }, 700)
        this.addEventListener('load', ({ detail: { doc } }) => {
            let isPointerSelecting = false
            doc.addEventListener('pointerdown', () => isPointerSelecting = true)
            doc.addEventListener('pointerup', () => isPointerSelecting = false)
            let isKeyboardSelecting = false
            doc.addEventListener('keydown', () => isKeyboardSelecting = true)
            doc.addEventListener('keyup', () => isKeyboardSelecting = false)
            doc.addEventListener('selectionchange', () => {
                if (this.scrolled) return
                const range = this.#lastVisibleRange
                if (!range) return
                const sel = doc.getSelection()
                if (!sel.rangeCount) return
                if (isPointerSelecting && sel.type === 'Range')
                    checkPointerSelection(range, sel)
                else if (isKeyboardSelecting) {
                    const selRange = sel.getRangeAt(0).cloneRange()
                    const backward = selectionIsBackward(sel)
                    if (!backward) selRange.collapse()
                    this.#scrollToAnchor(selRange)
                }
            })
            doc.addEventListener('focusin', e => this.scrolled ? null :
                // NOTE: `requestAnimationFrame` is needed in WebKit
                requestAnimationFrame(() => this.#scrollToAnchor(e.target)))
        })

        this.#mediaQueryListener = () => {
            if (!this.#view) return
            this.#background.style.background = getBackground(this.#view.document)
        }
        this.#mediaQuery.addEventListener('change', this.#mediaQueryListener)
    }
    attributeChangedCallback(name, _, value) {
        switch (name) {
            case 'flow':
                this.render()
                break
            case 'gap':
            case 'margin':
            case 'max-block-size':
            case 'max-column-count':
                this.#top.style.setProperty('--_' + name, value)
                break
            case 'max-inline-size':
                // needs explicit `render()` as it doesn't necessarily resize
                this.#top.style.setProperty('--_' + name, value)
                this.render()
                break
        }
    }
    open(book) {
        this.bookDir = book.dir
        this.sections = book.sections
        book.transformTarget?.addEventListener('data', ({ detail }) => {
            if (detail.type !== 'text/css') return
            const w = innerWidth
            const h = innerHeight
            detail.data = Promise.resolve(detail.data).then(data => data
                // unprefix as most of the props are (only) supported unprefixed
                .replace(/(?<=[{\s;])-epub-/gi, '')
                // replace vw and vh as they cause problems with layout
                .replace(/(\d*\.?\d+)vw/gi, (_, d) => parseFloat(d) * w / 100 + 'px')
                .replace(/(\d*\.?\d+)vh/gi, (_, d) => parseFloat(d) * h / 100 + 'px')
                // `page-break-*` unsupported in columns; replace with `column-break-*`
                .replace(/page-break-(after|before|inside)\s*:/gi, (_, x) =>
                    `-webkit-column-break-${x}:`)
                .replace(/break-(after|before|inside)\s*:\s*(avoid-)?page/gi, (_, x, y) =>
                    `break-${x}: ${y ?? ''}column`))
        })
    }
    // Maqros: gives the chapter `index`, loads it when it is not there. it stays hidden until #show
    #openChapter(index) {
        const known = this.#chapters.get(index)
        if (known) return known
        const chapter = { index, ready: false }
        this.#chapters.set(index, chapter)
        const dropped = new Promise(resolve => chapter.drop = () => resolve(false))
        const view = chapter.view = new View({
            container: this,
            onExpand: () => {
                this.#placeChapters()
                if (view !== this.#view) return
                // the reader scrolls now: the place is where the finger is, not where the last stop was
                if (this.#joined && performance.now() - this.#scrolledAt < 400) return
                // a page that is being turned must not jump back
                if (this.#slide) this.#slide.done.then(() => view === this.#view && this.#scrollToAnchor(this.#anchor))
                else this.#scrollToAnchor(this.#anchor)
            },
        })
        Object.assign(view.element.style, { position: 'absolute', visibility: 'hidden', pointerEvents: 'none' })
        const load = async () => {
            chapter.src = Promise.resolve(this.sections[index].load())
            const src = await chapter.src
            if (this.#chapters.get(index) !== chapter) return false
            this.#container.append(view.element)
            const afterLoad = doc => {
                if (doc.head) {
                    const $styleBefore = doc.createElement('style')
                    doc.head.prepend($styleBefore)
                    const $style = doc.createElement('style')
                    doc.head.append($style)
                    this.#styleMap.set(doc, [$styleBefore, $style])
                }
                this.#fillStyles(doc)
                this.dispatchEvent(new CustomEvent('load', { detail: { doc, index } }))
            }
            await view.load(src, afterLoad, ({ vertical, rtl }) => {
                Object.assign(chapter, { vertical, rtl })
                // written in another direction: its size is known only when it is open
                return this.#fits(chapter) ? this.#layout : null
            })
            chapter.ready = true
            // it was laid out before it was ready. without this its first page comes empty and the text jumps in later
            if (!this.#joined) this.#placeChapters()
            this.dispatchEvent(new CustomEvent('create-overlayer', {
                detail: {
                    doc: view.document, index,
                    attach: overlayer => view.overlayer = overlayer,
                },
            }))
            return true
        }
        chapter.loaded = Promise.race([dropped, load().catch(e => {
            console.warn(e)
            console.warn(new Error(`Failed to load section ${index}`))
            this.#closeChapter(chapter)
            return false
        })])
        return chapter
    }
    #closeChapter(chapter) {
        if (this.#chapters.get(chapter.index) !== chapter) return
        this.#chapters.delete(chapter.index)
        chapter.drop()
        chapter.view.destroy()
        chapter.view.element.remove()
        chapter.src?.then(() => {
            // it can be open again already
            if (!this.#chapters.has(chapter.index)) this.sections[chapter.index].unload?.()
        }, () => {})
    }
    // it has the same directions as the open one, so its pages can lie beside
    #fits({ vertical, rtl }) {
        return this.#view && vertical === this.#vertical && rtl === this.#rtl
    }
    // puts the loaded chapters over the empty pages at the edges of the open one
    #placeChapters() {
        if (!this.#view) return
        if (this.#joined) return this.#pileChapters()
        const { size, pages } = this
        const side = this.#vertical ? 'top' : this.#rtl ? 'right' : 'left'
        for (const chapter of this.#chapters.values()) {
            const { view, index, ready } = chapter
            if (view === this.#view) continue
            const dir = index === this.#adjacentIndex(1) ? 1 : index === this.#adjacentIndex(-1) ? -1 : 0
            const seen = ready && dir && view.pages > 0 && !this.scrolled && this.#fits(chapter)
            // the other side is 0 and not empty: without it the chapter stands under the open one, out of the screen,
            // and a blank page is turned
            Object.assign(view.element.style, this.#vertical ? { top: '', left: '0', right: '' } : { top: '0', left: '', right: '' })
            view.element.style.visibility = seen ? 'visible' : 'hidden'
            view.element.style[side] = seen ? `${(dir > 0 ? pages - 2 : -view.pages) * size}px` : '0'
        }
    }
    // one under another, so the text goes on without a stop
    get #joined() {
        return this.scrolled && !this.#vertical
    }
    // the chapters that touch the open one, in their order
    #pile() {
        const pile = [this.#chapters.get(this.#index)]
        for (const dir of [-1, 1]) {
            for (let index = this.#adjacentIndex(dir); index != null; index = this.#adjacentIndex(dir, index)) {
                const chapter = this.#chapters.get(index)
                if (!chapter?.ready || !this.#fits(chapter)) break
                pile[dir > 0 ? 'push' : 'unshift'](chapter)
            }
        }
        return pile
    }
    #pileChapters() {
        const pile = this.#pile()
        for (const chapter of this.#chapters.values()) {
            const seen = pile.includes(chapter)
            Object.assign(chapter.view.element.style, seen
                ? { position: 'relative', visibility: 'visible', pointerEvents: '', top: '', left: '', right: '', order: chapter.index }
                : { position: 'absolute', visibility: 'hidden', pointerEvents: 'none', top: '0', left: '0', right: '' })
        }
        this.#keepPlace()
    }
    // what is over the open chapter has got another height: the lines on the screen stay where they are
    #keepPlace() {
        const top = this.#view.element.offsetTop
        const moved = top - this.#top0
        this.#top0 = top
        if (!moved) return
        const rests = Math.abs(this.#container.scrollTop - this.#putAt) <= 1
        this.#container.scrollTop += moved
        if (rests) this.#putAt = this.#container.scrollTop
    }
    // the reader has scrolled into another chapter: it is the open one now
    #follow() {
        if (!this.#view || !this.#joined) return
        if (Math.abs(this.#container.scrollTop - this.#putAt) > 1) this.#scrolledAt = performance.now()
        const line = this.#container.scrollTop + this.size / 3
        const under = this.#pile().find(({ view: { element } }) =>
            line >= element.offsetTop && line < element.offsetTop + element.offsetHeight)
        if (under && under.view !== this.#view && !this.#locked) {
            this.#view = under.view
            if (this.#goal === this.#index) this.#goal = under.index
            this.#index = under.index
            this.#anchor = 0
            this.#justAnchored = false
            this.#top0 = under.view.element.offsetTop
            this.#background.style.background = getBackground(under.view.document)
        }
        this.#grow()
    }
    // loads what will be seen soon, and lets go what is far away
    #grow() {
        if (!this.#view || !this.#joined || this.#growing) return
        const { size } = this
        const { scrollTop, scrollHeight } = this.#container
        const pile = this.#pile()
        const below = scrollHeight - scrollTop - size
        for (const [dir, room, last] of [[1, below, pile.at(-1)], [-1, scrollTop, pile[0]]]) {
            const index = this.#adjacentIndex(dir, last.index)
            if (room > size * 2 || index == null || this.#chapters.get(index)?.ready) continue
            this.#growing = this.#openChapter(index).loaded.then(done => {
                this.#growing = null
                if (!done || !this.#view || !this.#joined) return
                this.#placeChapters()
                this.#grow()
            })
            return
        }
        // never the open one and never more than one at a time
        const far = pile.find(({ view }) => view !== this.#view && (
            view.element.offsetTop > scrollTop + size * 6 || view.element.offsetTop + view.element.offsetHeight < scrollTop - size * 5))
        if (far && (far === pile[0] || far === pile.at(-1))) {
            const { start } = this
            const rests = Math.abs(scrollTop - this.#putAt) <= 1
            this.#closeChapter(far)
            // the page is shorter now and the browser may have moved it already: the place is put, not shifted
            this.#top0 = this.#view.element.offsetTop
            this.#container.scrollTop = this.#top0 + start
            if (rests) this.#putAt = this.#container.scrollTop
        }
    }
    // the chapter takes the place of the open one, in one frame
    #show(chapter) {
        const { view, index, vertical, rtl } = chapter
        const old = this.#view
        const background = getBackground(view.document)
        if (this.#fits(chapter)) this.#background.style.background = background
        else view.render(this.#beforeRender({ vertical, rtl, background }))
        this.#view = view
        this.#index = index
        this.#anchor = 0
        if (old && !this.#joined) Object.assign(old.element.style, { position: 'absolute', visibility: 'hidden', pointerEvents: 'none' })
        Object.assign(view.element.style, {
            position: 'relative', visibility: '', pointerEvents: '', top: '', left: '', right: '' })
        this.#dropFar()
        this.#top0 = view.element.offsetTop
        this.#placeChapters()
    }
    #dropFar() {
        const near = [this.#index, this.#goal]
        if (this.#joined) near.push(...this.#pile().map(chapter => chapter.index))
        if (!this.scrolled) near.push(this.#adjacentIndex(-1), this.#adjacentIndex(1))
        for (const chapter of [...this.#chapters.values()])
            if (!near.includes(chapter.index)) this.#closeChapter(chapter)
    }
    // the reader rests on a page and an edge of the chapter is near: load what is behind it
    #prepare() {
        clearTimeout(this.#waiting)
        if (this.#joined) return this.#grow()
        if (this.scrolled) return
        this.#waiting = setTimeout(() => {
            if (!this.#view || this.scrolled) return
            if (this.#touchScrolled || this.#slide || this.#turning) return this.#prepare()
            const { page, pages } = this
            for (const [dir, rest] of [[1, pages - 2 - page], [-1, page - 1]]) {
                const index = this.#adjacentIndex(dir)
                if (rest > (dir > 0 ? 40 : 6) || index == null || this.#chapters.has(index)) continue
                this.#openChapter(index).loaded.then(() => this.#prepare())
                return // one after another
            }
        }, 90)
    }
    #beforeRender({ vertical, rtl, background }) {
        this.#vertical = vertical
        this.#rtl = rtl
        this.#top.classList.toggle('vertical', vertical)

        // set background to `doc` background
        // this is needed because the iframe does not fill the whole element
        this.#background.style.background = background

        const { width, height } = this.#container.getBoundingClientRect()
        const size = vertical ? height : width

        const style = getComputedStyle(this.#top)
        const maxInlineSize = parseFloat(style.getPropertyValue('--_max-inline-size'))
        const maxColumnCount = parseInt(style.getPropertyValue('--_max-column-count-spread'))
        const margin = parseFloat(style.getPropertyValue('--_margin'))
        this.#margin = margin

        const g = parseFloat(style.getPropertyValue('--_gap')) / 100
        // The gap will be a percentage of the #container, not the whole view.
        // This means the outer padding will be bigger than the column gap. Let
        // `a` be the gap percentage. The actual percentage for the column gap
        // will be (1 - a) * a. Let us call this `b`.
        //
        // To make them the same, we start by shrinking the outer padding
        // setting to `b`, but keep the column gap setting the same at `a`. Then
        // the actual size for the column gap will be (1 - b) * a. Repeating the
        // process again and again, we get the sequence
        //     x₁ = (1 - b) * a
        //     x₂ = (1 - x₁) * a
        //     ...
        // which converges to x = (1 - x) * a. Solving for x, x = a / (1 + a).
        // So to make the spacing even, we must shrink the outer padding with
        //     f(x) = x / (1 + x).
        // But we want to keep the outer padding, and make the inner gap bigger.
        // So we apply the inverse, f⁻¹ = -x / (x - 1) to the column gap.
        const gap = -g / (g - 1) * size

        const flow = this.getAttribute('flow')
        if (flow === 'scrolled') {
            // FIXME: vertical-rl only, not -lr
            this.setAttribute('dir', vertical ? 'rtl' : 'ltr')
            this.#top.style.padding = '0'
            const columnWidth = maxInlineSize

            this.heads = null
            this.feet = null
            this.#header.replaceChildren()
            this.#footer.replaceChildren()

            return this.#layout = { flow, width, height, margin, gap, columnWidth }
        }

        const divisor = Math.min(maxColumnCount, Math.ceil(size / maxInlineSize))
        const columnWidth = (size / divisor) - gap
        this.setAttribute('dir', rtl ? 'rtl' : 'ltr')

        const marginalDivisor = vertical
            ? Math.min(2, Math.ceil(width / maxInlineSize))
            : divisor
        const marginalStyle = {
            gridTemplateColumns: `repeat(${marginalDivisor}, 1fr)`,
            gap: `${gap}px`,
            direction: this.bookDir === 'rtl' ? 'rtl' : 'ltr',
        }
        Object.assign(this.#header.style, marginalStyle)
        Object.assign(this.#footer.style, marginalStyle)
        const heads = makeMarginals(marginalDivisor, 'head')
        const feet = makeMarginals(marginalDivisor, 'foot')
        this.heads = heads.map(el => el.children[0])
        this.feet = feet.map(el => el.children[0])
        this.#header.replaceChildren(...heads)
        this.#footer.replaceChildren(...feet)

        return this.#layout = { height, width, margin, gap, columnWidth }
    }
    render() {
        if (!this.#view) return
        // Maqros: first the page that is being turned, its place is kept
        if (this.#slide) {
            const { stop, done } = this.#slide
            stop()
            done.then(() => this.render())
            return
        }
        // Maqros: a part of the chapter is another line in another layout, the words on the screen are not
        const words = this.#lastVisibleRange
        if (this.#anchor > 0 && this.#anchor < 1 && words?.toString().trim() && words.startContainer.ownerDocument === this.#view.document) this.#anchor = words
        this.#view.render(this.#beforeRender({
            vertical: this.#vertical,
            rtl: this.#rtl,
        }))
        // Maqros: from pages to the long page or back: the chapters beside have to lie in the new way first
        this.#placeChapters()
        this.#scrollToAnchor(this.#anchor)
        this.#dropFar()
        for (const chapter of this.#chapters.values())
            if (chapter.view !== this.#view && chapter.ready && this.#fits(chapter)) chapter.view.render(this.#layout)
        this.#placeChapters()
        this.#prepare()
    }
    get scrolled() {
        return this.getAttribute('flow') === 'scrolled'
    }
    get scrollProp() {
        const { scrolled } = this
        return this.#vertical ? (scrolled ? 'scrollLeft' : 'scrollTop')
            : scrolled ? 'scrollTop' : 'scrollLeft'
    }
    get sideProp() {
        const { scrolled } = this
        return this.#vertical ? (scrolled ? 'width' : 'height')
            : scrolled ? 'height' : 'width'
    }
    get size() {
        return this.#container.getBoundingClientRect()[this.sideProp]
    }
    get viewSize() {
        return this.#view.element.getBoundingClientRect()[this.sideProp]
    }
    get start() {
        return Math.abs(this.#container[this.scrollProp]) - this.#above // Maqros
    }
    // Maqros: the height of the chapters over the open one
    get #above() {
        return this.#view && this.#joined ? this.#view.element.offsetTop : 0
    }
    // Maqros: what can still be scrolled down
    get #below() {
        return this.#joined ? this.#container.scrollHeight - this.#container.scrollTop - this.size
            : this.viewSize - this.end
    }
    get end() {
        return this.start + this.size
    }
    get page() {
        return Math.floor(((this.start + this.end) / 2) / this.size)
    }
    get pages() {
        return Math.round(this.viewSize / this.size)
    }
    scrollBy(dx, dy) {
        const delta = this.#vertical ? dy : dx
        const element = this.#container
        const { scrollProp } = this
        const [offset, a, b] = this.#scrollBounds
        const rtl = this.#rtl
        const min = rtl ? offset - b : offset - a
        const max = rtl ? offset + a : offset + b
        element[scrollProp] = Math.max(min, Math.min(max,
            element[scrollProp] + delta))
    }
    // Maqros: the text moves by itself in the "scrolled" flow. false = the end of the chapter is on the screen
    scrollOn(distance) {
        if (!this.#view || this.#below <= 2) return false
        this.#container[this.scrollProp] += this.#vertical && this.#rtl ? -distance : distance
        // the place is reported when the scrolling stops, and here it may not stop for a long time
        if (!(performance.now() - this.#movedAt < 2000)) {
            this.#movedAt = performance.now()
            this.#afterScroll('scroll')
        }
        return true
    }
    // Maqros: way = -1, 0 or 1: the page before, the same one or the next one. never two at once
    snap(way = 0, speed = 0) {
        const [offset, a, b] = this.#scrollBounds
        const { pages, size } = this
        const place = Math.abs(offset)
        const page = Math.round(Math.max(place - a, Math.min(place + b, place + way * size)) / size)
        this.#pushed = Math.abs(speed)

        // Maqros: a key that is pressed meanwhile waits for the new chapter
        const turning = this.#turning = this.#scrollToPage(page, 'snap').then(() => {
            const dir = page <= 0 ? -1 : page >= pages - 1 ? 1 : null
            if (dir) return this.#goTo({
                index: this.#adjacentIndex(dir),
                anchor: dir < 0 ? () => 1 : () => 0,
            })
        }).finally(() => {
            if (this.#turning === turning) this.#turning = null
        })
    }
    #onTouchStart(e) {
        const touch = e.changedTouches[0]
        this.#edge = !this.scrolled || !this.#view ? 0 : this.#below <= 2 ? 1 : this.start + this.#above <= 2 ? -1 : 0
        this.#from = { x: touch?.screenX, y: touch?.screenY }
        this.#touchState = {
            x: touch?.screenX, y: touch?.screenY,
            // Maqros: the last places of the finger along the pages. a light push may have only one move, so the start is here too
            moves: touch ? [{ at: -(this.#vertical ? touch.screenY : touch.screenX), t: e.timeStamp }] : [],
        }
    }
    #onTouchMove(e) {
        const state = this.#touchState
        if (!state || state.pinched) return
        state.pinched = globalThis.visualViewport.scale > 1
        if (this.scrolled || state.pinched) return
        if (e.touches.length > 1) {
            if (this.#touchScrolled) e.preventDefault()
            return
        }
        e.preventDefault()
        if (state.other) return
        state.by ??= this.getSwipe?.() ?? {} // Maqros: { up, turn } when the page does not follow the finger
        const touch = e.changedTouches[0]
        const x = touch.screenX, y = touch.screenY
        // Maqros: the first centimetre says where the finger goes. a move across the pages turns nothing
        if (!this.#touchScrolled) {
            const down = state.by.turn ? state.by.up : this.#vertical
            const along = down ? y - this.#from.y : x - this.#from.x
            const across = down ? x - this.#from.x : y - this.#from.y
            state.moves.push({ at: -(down ? y : x), t: e.timeStamp })
            if (Math.hypot(along, across) < 10) return
            if (Math.abs(along) < Math.abs(across) * 1.2) return state.other = true
            this.#slide?.stop()
            this.#touchScrolled = true
            state.x = x
            state.y = y
            return
        }
        const dx = state.x - x, dy = state.y - y
        state.x = x
        state.y = y
        state.moves.push({ at: -((state.by.turn ? state.by.up : this.#vertical) ? y : x), t: e.timeStamp })
        if (!state.by.turn) this.scrollBy(dx, dy)
    }
    #onTouchEnd(e) {
        const turned = this.#touchScrolled
        this.#touchScrolled = false
        if (this.scrolled) {
            // Maqros: a chapter that is not joined to its neighbour: a pull over its edge opens the next one
            const touch = e.changedTouches[0]
            if (!this.#edge || !touch || globalThis.visualViewport.scale > 1) return
            const way = this.#vertical ? touch.screenX - this.#from.x : this.#from.y - touch.screenY
            if (way * this.#edge > 60) this.#edge > 0 ? this.next() : this.prev()
            return
        }

        if (!turned) return // Maqros: a tap, or a move across
        const { moves, by } = this.#touchState
        const touch = e.changedTouches[0]
        const moved = (by.turn ? by.up : this.#vertical) ? this.#from.y - touch.screenY : this.#from.x - touch.screenX
        const speed = e.type === 'touchcancel' ? 0 : this.speedOf?.(moves, e.timeStamp) ?? 0
        const way = e.type === 'touchcancel' ? 0 : this.swiped?.(moved, speed, this.size) ?? 0
        if (by.turn) return void (way && by.turn(way))
        this.snap(this.#rtl ? -way : way, way ? speed : 0)
    }
    // allows one to process rects as if they were LTR and horizontal
    #getRectMapper() {
        if (this.scrolled) {
            const size = this.viewSize
            const margin = this.#margin
            return this.#vertical
                ? ({ left, right }) =>
                    ({ left: size - right - margin, right: size - left - margin })
                : ({ top, bottom }) => ({ left: top + margin, right: bottom + margin })
        }
        const pxSize = this.pages * this.size
        return this.#rtl
            ? ({ left, right }) =>
                ({ left: pxSize - right, right: pxSize - left })
            : this.#vertical
                ? ({ top, bottom }) => ({ left: top, right: bottom })
                : f => f
    }
    async #scrollToRect(rect, reason) {
        if (this.scrolled) {
            const offset = this.#getRectMapper()(rect).left - this.#margin
            return this.#scrollTo(offset, reason)
        }
        const offset = this.#getRectMapper()(rect).left
        return this.#scrollToPage(Math.floor(offset / this.size) + (this.#rtl ? -1 : 1), reason)
    }
    async #scrollTo(offset, reason, smooth) {
        this.#slide?.stop()
        const element = this.#container
        const { scrollProp, size } = this
        offset += this.#above
        if (element[scrollProp] === offset) {
            this.#scrollBounds = [offset, this.atStart ? 0 : size, this.atEnd ? 0 : size]
            this.#afterScroll(reason)
            return
        }
        // FIXME: vertical-rl only, not -lr
        if (this.scrolled && this.#vertical) offset = -offset
        // Maqros: a short way takes less time, and the page starts as fast as the finger has left it
        const byFinger = reason === 'snap'
        if ((byFinger || smooth && !this.scrolled) && this.canMove?.(byFinger)) {
            const from = element[scrollProp]
            const way = Math.min(1, Math.abs(offset - from) / size)
            // a quick push ends sooner. more than 3 would throw the page over its place
            const time = byFinger ? Math.max(150, 170 + 150 * way - 60 * Math.min(1, this.#pushed)) : 300 * (this.getPace?.() ?? 1)
            const push = byFinger ? Math.min(3, Math.max(1.2, this.#pushed * time / Math.max(1, way * size))) : 2.4
            const slide = this.#slide = animate(from, offset, time, glide(push),
                x => element[scrollProp] = x)
            return slide.done.then(() => {
                if (this.#slide === slide) this.#slide = null
                this.#scrollBounds = [offset, this.atStart ? 0 : size, this.atEnd ? 0 : size]
                this.#afterScroll(reason)
            })
        }
        else {
            element[scrollProp] = offset
            this.#putAt = element[scrollProp]
            this.#scrollBounds = [offset, this.atStart ? 0 : size, this.atEnd ? 0 : size]
            this.#afterScroll(reason)
        }
    }
    async #scrollToPage(page, reason, smooth) {
        const offset = this.size * (this.#rtl ? -page : page)
        return this.#scrollTo(offset, reason, smooth)
    }
    // Maqros: the place where the reader has stopped. the first word of the page is not it after the text was laid out again
    get kept() {
        return this.#anchor?.startContainer ? this.#anchor : null
    }
    // Maqros: no page is moving
    async settled() {
        while (this.#turning || this.#slide) await (this.#turning ?? this.#slide.done)
    }
    async scrollToAnchor(anchor, select) {
        return this.#scrollToAnchor(anchor, select ? 'selection' : 'navigation')
    }
    async #scrollToAnchor(anchor, reason = 'anchor') {
        this.#anchor = anchor
        const rects = uncollapse(toShown(anchor))?.getClientRects?.() // Maqros: shown
        // if anchor is an element or a range
        if (rects) {
            // when the start of the range is immediately after a hyphen in the
            // previous column, there is an extra zero width rect in that column
            const rect = Array.from(rects)
                .find(r => r.width > 0 && r.height > 0) || rects[0]
            if (!rect) return false // Maqros: the place is not on any page
            await this.#scrollToRect(rect, reason)
            return
        }
        // if anchor is a fraction
        if (this.scrolled) {
            await this.#scrollTo(anchor === 1 ? Math.max(0, this.viewSize - this.size) : anchor * this.viewSize, reason)
            return
        }
        const { pages } = this
        if (!pages) return
        const textPages = pages - 2
        const newPage = Math.round(anchor * (textPages - 1))
        await this.#scrollToPage(newPage + 1, reason)
    }
    #getVisibleRange() {
        if (this.scrolled) return getVisibleRange(this.#view.document,
            this.start + this.#margin, this.end - this.#margin, this.#getRectMapper())
        const size = this.#rtl ? -this.size : this.size
        return getVisibleRange(this.#view.document,
            this.start - size, this.end - size, this.#getRectMapper())
    }
    #afterScroll(reason) {
        // the first and the last page are empty edges between two sections. a turn only passes them,
        // so they are not a place in the book
        const { page, pages } = this
        if (!this.scrolled && pages > 2 && (page < 1 || page > pages - 2)) return

        const range = this.#getVisibleRange()
        this.#lastVisibleRange = range
        // don't set new anchor if relocation was to scroll to anchor
        if (reason !== 'selection' && reason !== 'navigation' && reason !== 'anchor')
            this.#anchor = range
        else this.#justAnchored = true

        const index = this.#index
        const detail = { reason, range, index }
        if (this.scrolled) {
            detail.fraction = Math.max(0, Math.min(1, this.start / this.viewSize))
            detail.size = Math.min(1, this.size / this.viewSize) // Maqros
        }
        else if (pages > 0) {
            const textPages = pages - 2 // 0 = no text, or it is not laid out yet
            this.#header.style.visibility = page > 1 ? 'visible' : 'hidden'
            detail.fraction = textPages > 0 ? (page - 1) / textPages : 0
            detail.size = textPages > 0 ? 1 / textPages : 0
        }
        this.dispatchEvent(new CustomEvent('relocate', { detail }))
        this.#prepare() // Maqros
    }
    #canGoToIndex(index) {
        return index >= 0 && index <= this.sections.length - 1
    }
    // Maqros: the old chapter stays on the screen until the new one is ready
    async #goTo({ index, anchor, select }) {
        const turn = ++this.#turn
        this.#goal = index
        const isNew = index !== this.#index
        let hasFocus = false
        if (isNew) {
            const loaded = await this.#openChapter(index).loaded
            if (turn !== this.#turn) return
            if (!loaded) { // back from the empty edge
                this.#goal = this.#index
                if (this.#view) await this.#scrollToAnchor(this.#anchor)
                return
            }
            hasFocus = this.#view?.document?.hasFocus()
            this.#show(this.#chapters.get(index))
        }
        const found = await this.scrollToAnchor((typeof anchor === 'function'
            ? anchor(this.#view.document) : anchor) ?? 0, select)
        if (found === false && isNew) await this.scrollToAnchor(0) // at least the chapter
        if (hasFocus) this.focusView()
    }
    async goTo(target) {
        if (this.#locked) return
        const resolved = await target
        if (this.#canGoToIndex(resolved.index)) return this.#goTo(resolved)
    }
    // Maqros: one press goes a little less than the screen, the last line is seen again
    get #screen() {
        return this.size - this.#margin * 2
    }
    #scrollPrev(distance) {
        if (!this.#view) return true
        if (this.scrolled) {
            if (this.start + this.#above > 0) return this.#scrollTo(
                Math.max(-this.#above, this.start - (distance ?? this.#screen)), null, true)
            return true
        }
        if (this.atStart) return
        const page = this.page - 1
        return this.#scrollToPage(page, 'page', true).then(() => page <= 0)
    }
    #scrollNext(distance) {
        if (!this.#view) return true
        if (this.scrolled) {
            if (this.#below > 2) return this.#scrollTo(
                this.start + (distance ?? this.#screen), null, true)
            return true
        }
        if (this.atEnd) return
        const page = this.page + 1
        const pages = this.pages
        return this.#scrollToPage(page, 'page', true).then(() => page >= pages - 1)
    }
    get atStart() {
        return this.#adjacentIndex(-1) == null && this.page <= 1
    }
    get atEnd() {
        return this.#adjacentIndex(1) == null && this.page >= this.pages - 2
    }
    #adjacentIndex(dir, from = this.#index) {
        for (let index = from + dir; this.#canGoToIndex(index); index += dir)
            if (this.sections[index]?.linear !== 'no') return index
    }
    // Maqros: the next key ends the move of the last one, so no key is lost
    async #turnPage(dir, distance) {
        if (this.#turning) {
            this.#slide?.stop()
            await this.#turning
        }
        if (this.#locked) return
        const turning = this.#turning = this.#turnNow(dir, distance)
        try {
            return await turning
        } finally {
            if (this.#turning === turning) this.#turning = null
        }
    }
    async #turnNow(dir, distance) {
        this.#locked = true
        try {
            const prev = dir === -1
            const shouldGo = await (prev ? this.#scrollPrev(distance) : this.#scrollNext(distance))
            if (shouldGo) await this.#goTo({
                index: this.#adjacentIndex(dir),
                anchor: prev ? () => 1 : () => 0,
            })
        } finally {
            this.#locked = false
        }
    }
    prev(distance) {
        return this.#turnPage(-1, distance)
    }
    next(distance) {
        return this.#turnPage(1, distance)
    }
    prevSection() {
        return this.goTo({ index: this.#adjacentIndex(-1) })
    }
    nextSection() {
        return this.goTo({ index: this.#adjacentIndex(1) })
    }
    firstSection() {
        const index = this.sections.findIndex(section => section.linear !== 'no')
        return this.goTo({ index })
    }
    lastSection() {
        const index = this.sections.findLastIndex(section => section.linear !== 'no')
        return this.goTo({ index })
    }
    getContents() {
        if (this.#view) return [{
            index: this.#index,
            overlayer: this.#view.overlayer,
            doc: this.#view.document,
        }]
        return []
    }
    // Maqros: also the chapters that wait beside the open one
    getLoaded() {
        return [...this.#chapters.values()].filter(({ view }) => view.document)
            .map(({ index, view }) => ({ index, overlayer: view.overlayer, doc: view.document }))
    }
    #fillStyles(doc) {
        const styles = this.#styles
        const $$styles = this.#styleMap.get(doc)
        if (!$$styles || styles == null) return
        const [$beforeStyle, $style] = $$styles
        if (Array.isArray(styles)) {
            const [beforeStyle, style] = styles
            $beforeStyle.textContent = beforeStyle
            $style.textContent = style
        } else $style.textContent = styles
    }
    setStyles(styles) {
        this.#styles = styles
        for (const { doc } of this.getLoaded()) this.#fillStyles(doc)
        if (!this.#view) return

        // NOTE: needs `requestAnimationFrame` in Chromium
        requestAnimationFrame(() => {
            if (this.#view) this.#background.style.background = getBackground(this.#view.document)
        })

        // needed because the resize observer doesn't work in Firefox
        for (const { view } of this.#chapters.values())
            view.document?.fonts?.ready?.then(() => view.refit())
    }
    focusView() {
        this.#view.document.defaultView.focus()
    }
    destroy() {
        this.#observer.unobserve(this)
        clearTimeout(this.#waiting)
        this.#turn++
        this.#slide?.stop()
        this.#view = null
        for (const chapter of [...this.#chapters.values()]) this.#closeChapter(chapter)
        this.#mediaQuery.removeEventListener('change', this.#mediaQueryListener)
    }
}

customElements.define('foliate-paginator', Paginator)
