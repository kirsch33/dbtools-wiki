// DocFX imports the default export of this module when a page starts.

const color = name => getComputedStyle(document.documentElement).getPropertyValue(`--dbt-${name}`).trim()

export default {
  defaultTheme: 'dark',

  // DocFX links a picture to its file. The viewer opens it instead.
  showLightbox: () => false,

  // Highlight.js has no Mermaid grammar and warns about it.
  configureHljs: hljs => hljs.registerLanguage('mermaid', () => ({})),

  // DocFX reads this again when the theme changes.
  get mermaid() {
    const [paper, surface, fill, border, text, muted, line] =
      ['paper', 'card-surface', 'diagram-fill', 'border', 'body', 'body-light', 'link'].map(color)
    return {
      theme: 'base',
      themeVariables: {
        darkMode: document.documentElement.dataset.bsTheme === 'dark',
        fontFamily: getComputedStyle(document.body).fontFamily,
        fontSize: '15px',
        background: surface,
        primaryColor: fill,
        primaryBorderColor: border,
        primaryTextColor: text,
        secondaryColor: surface,
        secondaryTextColor: text,
        tertiaryColor: paper,
        tertiaryBorderColor: border,
        tertiaryTextColor: text,
        textColor: text,
        lineColor: line,
        edgeLabelBackground: surface,
        labelTextColor: text,
        noteBkgColor: paper,
        noteBorderColor: line,
        noteTextColor: muted
      },
      flowchart: { nodeSpacing: 24, rankSpacing: 40 },
      sequence: { actorMargin: 24, width: 110 }
    }
  },

  start() {
    // DocFX reads the system theme only when a page loads.
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', event => {
      if (localStorage.getItem('theme') === 'auto') document.documentElement.dataset.bsTheme = event.matches ? 'dark' : 'light'
    })
    startBar()
    startSearch()
    startViewer()
  }
}

function startBar() {
  // The bar shows the page title while the heading is out of view.
  const heading = document.querySelector('article h1')
  if (heading) {
    new IntersectionObserver(([entry]) => {
      document.body.classList.toggle('past-title', entry.boundingClientRect.bottom <= 60)
    }, { rootMargin: '-60px 0px 0px' }).observe(heading)
  }

  const top = document.getElementById('to-top')
  top.addEventListener('click', () => scrollTo({ top: 0 }))
  const update = () => { top.hidden = scrollY < 2 * innerHeight }
  addEventListener('scroll', update, { passive: true })
  update()
}

const AREAS = { 'user-guide/': 'User Guide', 'developer-guide/': 'Developer Guide', 'api/': 'API Reference' }
const AREA_PAGES = 5
const PAGE_SECTIONS = 3

function startSearch() {
  const dialog = document.getElementById('search')
  const field = dialog.querySelector('input')
  const results = dialog.querySelector('.results')
  const index = new URL(dialog.dataset.index, location.href)
  const links = () => [...results.querySelectorAll('a')]
  let pages

  markFoundWords()
  document.querySelector('.search-button').addEventListener('click', open)
  addEventListener('keydown', event => {
    const typing = event.target.closest?.('input, textarea, select, dialog')
    if ((event.key === '/' && !typing) || (event.key === 'k' && (event.ctrlKey || event.metaKey))) {
      event.preventDefault()
      open()
    }
  })
  dialog.addEventListener('click', event => event.target === dialog && dialog.close())
  dialog.addEventListener('keydown', event => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) {
      const stops = [field, ...links()]
      stops[stops.indexOf(document.activeElement) + step]?.focus()
    } else if (event.key === 'Enter' && event.target === field) {
      links()[0]?.click()
    } else {
      return
    }
    event.preventDefault()
  })
  field.addEventListener('input', show)

  async function open() {
    if (dialog.open) return
    dialog.showModal()
    field.select()
    if (pages) return
    try {
      pages = await (await fetch(index, { cache: 'no-cache' })).json()
      show()
    } catch {
      results.textContent = 'The search index did not load. Try again.'
    }
  }

  function show() {
    const words = patterns(field.value)
    results.replaceChildren()
    results.scrollTop = 0
    if (!pages || !words.length) return
    const found = pages.map(page => match(page, words)).filter(Boolean).sort((a, b) => b.score - a.score)
    for (const [folder, name] of Object.entries(AREAS)) {
      const inArea = found.filter(page => page.href.startsWith(folder))
      if (!inArea.length) continue
      const area = add(results, 'section')
      add(area, 'h2', `${name} `).append(add(area, 'small', inArea.length))
      inArea.slice(0, AREA_PAGES).forEach(page => showPage(area, page, words))
      if (inArea.length <= AREA_PAGES) continue
      const more = add(area, 'button', `Show all ${inArea.length}`)
      more.type = 'button'
      more.addEventListener('click', () => {
        more.remove()
        inArea.slice(AREA_PAGES).forEach(page => showPage(area, page, words))
      })
    }
    if (!found.length) results.textContent = 'No page has these words.'
  }

  function showPage(area, page, words) {
    const link = (section, className) => {
      const a = add(area, 'a')
      a.className = className
      const url = new URL(page.href, index)
      url.searchParams.set('find', field.value.trim())
      url.hash = section?.id ?? ''
      a.href = url
      return a
    }
    addMarked(add(link(null, 'page'), 'b'), page.title, words)
    for (const section of page.sections.slice(0, PAGE_SECTIONS)) {
      const a = link(section, 'found')
      if (section.heading) addMarked(add(a, 'b'), section.heading, words)
      addMarked(add(a, 'span'), excerpt(section.text, words), words)
    }
  }
}

function add(parent, tag, text = '') {
  const element = document.createElement(tag)
  element.textContent = text
  parent.append(element)
  return element
}

// A plural also finds the singular.
function patterns(query) {
  return (query.match(/\S+/g) ?? []).map(word => {
    const stem = word.length > 3 ? word.replace(/s$/i, '') : word
    return new RegExp(stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (word.length > 3 ? 's?' : ''), 'i')
  })
}

// A page matches if it has every word. Its best sections have them all in one place.
function match([href, title, sections], words) {
  const weigh = (text, word, weight) => {
    const at = text.search(word)
    return at < 0 ? 0 : /[a-z0-9]/i.test(text[at - 1] ?? '') ? weight : 2 * weight
  }
  const missing = new Set(words)
  const scored = sections.map(([id, heading, text]) => {
    let score = 0
    let all = true
    for (const word of words) {
      const here = weigh(heading, word, 20) + weigh(text, word, 3)
      const inTitle = weigh(title, word, 40)
      if (here || inTitle) missing.delete(word)
      else all = false
      score += here
    }
    return { id, heading, text, score: all ? 4 * score : score }
  }).filter(section => section.score).sort((a, b) => b.score - a.score)
  if (missing.size) return null
  const titleScore = words.reduce((sum, word) => sum + weigh(title, word, 40), 0)
  return { href, title, sections: scored, score: 4 * titleScore + (scored[0]?.score ?? 0) + scored.length }
}

function excerpt(text, words) {
  const at = Math.min(...words.map(word => text.search(word)).filter(at => at >= 0))
  if (at === Infinity || at < 30) return text.slice(0, 200)
  return `…${text.slice(text.indexOf(' ', at - 24) + 1, at + 160)}`
}

function addMarked(parent, text, words) {
  const any = new RegExp(`(${words.map(word => word.source).join('|')})`, 'i')
  text.split(any).forEach((part, index) => index % 2 ? add(parent, 'mark', part) : parent.append(part))
}

// The page that a result opens shows the words until Esc.
function markFoundWords() {
  const url = new URL(location.href)
  const words = patterns(url.searchParams.get('find') ?? '')
  if (!words.length) return
  url.searchParams.delete('find')
  history.replaceState(history.state, '', url)
  if (!CSS.highlights) return
  const any = new RegExp(words.map(word => word.source).join('|'), 'gi')
  const highlight = new Highlight()
  const texts = document.createTreeWalker(document.querySelector('article'), NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const text = texts.currentNode
    if (text.parentElement.closest('.lang-mermaid')) continue
    for (const { 0: word, index } of text.data.matchAll(any)) {
      const range = new Range()
      range.setStart(text, index)
      range.setEnd(text, index + word.length)
      highlight.add(range)
      const details = text.parentElement.closest('details')
      if (details) details.open = true
    }
  }
  CSS.highlights.set('found', highlight)
  if (url.hash) document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView({ behavior: 'instant' })
  addEventListener('keydown', event => event.key === 'Escape' && CSS.highlights.delete('found'))
}

function startViewer() {
  const viewer = document.getElementById('viewer')
  const stage = viewer.querySelector('.stage')
  const pointers = new Map()
  let picture, opener, scale, x, y, moved, pressedPicture, lastTap

  document.querySelectorAll('article img, article pre:has(> code.lang-mermaid)').forEach(element => {
    if (element.closest('a')) return
    const frame = document.createElement('span')
    frame.className = 'picture'
    element.replaceWith(frame)
    const name = element.alt || 'diagram'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'bi bi-arrows-angle-expand'
    button.setAttribute('aria-label', `Enlarge: ${name}`)
    frame.append(element, button)
    frame.addEventListener('click', () => open(frame.querySelector('img, svg'), button, name))
  })

  viewer.querySelector('.reset').addEventListener('click', reset)
  viewer.querySelector('.close').addEventListener('click', () => viewer.close())
  viewer.addEventListener('close', () => {
    stage.replaceChildren()
    opener.focus({ preventScroll: true })
    if (history.state?.viewer) history.back()
  })
  // The Back button closes the viewer and stays on the page.
  addEventListener('popstate', () => viewer.open && viewer.close())
  addEventListener('resize', () => viewer.open && fit())

  function open(source, button, name) {
    if (!source) return
    opener = button
    picture = source.cloneNode(true)
    picture.removeAttribute('style')
    stage.replaceChildren(picture)
    viewer.setAttribute('aria-label', name)
    history.pushState({ viewer: true }, '')
    viewer.showModal()
    reset()
  }

  // Show the whole picture, as large as the window allows. A small image grows to twice its size at most.
  function fit() {
    const box = picture.viewBox?.baseVal
    // finish_pages.py gives each picture its size, so the viewer does not wait for the file.
    const width = box ? box.width : picture.getAttribute('width')
    const height = box ? box.height : picture.getAttribute('height')
    const size = Math.min(stage.clientWidth / width, stage.clientHeight / height, 2)
    picture.style.width = `${width * size}px`
    picture.style.height = `${height * size}px`
    move(0, 0)
  }

  function reset() {
    pointers.clear()
    scale = 1
    x = y = lastTap = 0
    fit()
  }

  // Keep a zoomed picture over the window, and a smaller one in its middle.
  function move(dx, dy) {
    const limitX = Math.max(0, (picture.offsetWidth || parseFloat(picture.style.width)) * scale - stage.clientWidth) / 2
    const limitY = Math.max(0, (picture.offsetHeight || parseFloat(picture.style.height)) * scale - stage.clientHeight) / 2
    x = Math.min(limitX, Math.max(-limitX, x + dx))
    y = Math.min(limitY, Math.max(-limitY, y + dy))
    picture.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
  }

  // Zoom and keep the point of the picture under (clientX, clientY) in place.
  function zoom(factor, clientX, clientY) {
    const next = Math.min(12, Math.max(1, scale * factor))
    const area = stage.getBoundingClientRect()
    const fromX = clientX - area.left - area.width / 2 - x
    const fromY = clientY - area.top - area.height / 2 - y
    const change = 1 - next / scale
    scale = next
    move(fromX * change, fromY * change)
  }

  const center = () => {
    const points = [...pointers.values()]
    const [a, b = a] = points
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) }
  }

  stage.addEventListener('wheel', event => {
    event.preventDefault()
    const pixels = event.deltaY * (event.deltaMode ? 20 : 1)
    zoom(Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.002)), event.clientX, event.clientY)
  }, { passive: false })

  // The mouse pans the picture. The browser would start to drag its file.
  stage.addEventListener('dragstart', event => event.preventDefault())

  // Without this the browser takes a quick drag for a scroll and ignores the next tap.
  stage.addEventListener('touchmove', event => event.preventDefault(), { passive: false })

  stage.addEventListener('pointerdown', event => {
    if (event.button) return
    if (!pointers.size) {
      moved = 0
      pressedPicture = picture.contains(event.target)
    }
    stage.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.size > 1) moved = Infinity
  })

  stage.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return
    const before = center()
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const after = center()
    moved += Math.hypot(after.x - before.x, after.y - before.y)
    move(after.x - before.x, after.y - before.y)
    if (before.spread && after.spread) zoom(after.spread / before.spread, after.x, after.y)
  })

  for (const type of ['pointerup', 'pointercancel']) {
    stage.addEventListener(type, event => {
      pointers.delete(event.pointerId)
      if (type === 'pointercancel') moved = Infinity
    })
  }

  // A tap ends in a click. Closing on the click keeps it from reaching the page below.
  stage.addEventListener('click', event => {
    if (moved > 8) return
    if (!pressedPicture) return viewer.close()
    if (event.timeStamp - lastTap < 350) {
      lastTap = 0
      if (scale > 1) reset()
      else zoom(3, event.clientX, event.clientY)
    } else {
      lastTap = event.timeStamp
    }
  })
}
