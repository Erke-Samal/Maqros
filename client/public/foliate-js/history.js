// Maqros: this class was in view.js, it is a file of its own for the tests
export class History extends EventTarget {
    #arr = []
    #index = -1
    #places = [] // Maqros: what the reader saw there
    #pull // Maqros: the last pull of the slider
    getPlace // Maqros: gives the place that is on the screen now
    pushState(x) {
        const last = this.#arr[this.#index]
        if (last === x || last?.fraction && last.fraction === x.fraction) return
        // Maqros: while the slider is pulled, the way back leads to the page before it
        if (x?.pull && x.pull === this.#pull) return this.replaceState(x)
        this.#pull = x?.pull
        this.#arr[++this.#index] = x
        this.#arr.length = this.#index + 1
        this.#places[this.#index] = this.getPlace?.()
        this.dispatchEvent(new Event('index-change'))
    }
    replaceState(x) {
        const index = this.#index
        this.#arr[index] = x
        this.#places[index] = this.getPlace?.()
    }
    back() {
        const index = this.#index
        if (index <= 0) return
        this.#pull = null
        const detail = { state: this.#arr[index - 1] }
        this.#index = index - 1
        this.dispatchEvent(new CustomEvent('popstate', { detail }))
        this.dispatchEvent(new Event('index-change'))
    }
    forward() {
        const index = this.#index
        if (index >= this.#arr.length - 1) return
        const detail = { state: this.#arr[index + 1] }
        this.#index = index + 1
        this.dispatchEvent(new CustomEvent('popstate', { detail }))
        this.dispatchEvent(new Event('index-change'))
    }
    // Maqros: the place where `back` leads
    get before() {
        return this.#places[this.#index - 1]
    }
    get canGoBack() {
        return this.#index > 0
    }
    get canGoForward() {
        return this.#index < this.#arr.length - 1
    }
    clear() {
        this.#arr = []
        this.#index = -1
        this.#places = []
        this.#pull = null
    }
}
