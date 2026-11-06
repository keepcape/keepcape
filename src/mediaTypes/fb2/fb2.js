const normalizeWhitespace = str => str ? str
    .replace(/[\t\n\f\r ]+/g, ' ')
    .replace(/^[\t\n\f\r ]+/, '')
    .replace(/[\t\n\f\r ]+$/, '') : ''
const getElementText = el => normalizeWhitespace(el?.textContent)

const NS = {
    XLINK: 'http://www.w3.org/1999/xlink',
    EPUB: 'http://www.idpf.org/2007/ops',
}

const MIME = {
    XML: 'application/xml',
    XHTML: 'application/xhtml+xml',
}

export const FB2_BINARY_PREFIX = 'fb2-bin/'

const STYLE = {
    'strong': ['strong', 'self'],
    'emphasis': ['em', 'self'],
    'style': ['span', 'self'],
    'a': 'anchor',
    'strikethrough': ['s', 'self'],
    'sub': ['sub', 'self'],
    'sup': ['sup', 'self'],
    'code': ['code', 'self'],
    'image': 'image',
}

const TABLE = {
    'tr': ['tr', {
        'th': ['th', STYLE, ['colspan', 'rowspan', 'align', 'valign']],
        'td': ['td', STYLE, ['colspan', 'rowspan', 'align', 'valign']],
    }, ['align']],
}

const POEM = {
    'epigraph': ['blockquote'],
    'subtitle': ['h2', STYLE],
    'text-author': ['p', STYLE],
    'date': ['p', STYLE],
    'stanza': 'stanza',
}

const SECTION = {
    'title': ['header', {
        'p': ['h1', STYLE],
        'empty-line': ['br'],
    }],
    'epigraph': ['blockquote', 'self'],
    'image': 'image',
    'annotation': ['aside'],
    'section': ['section', 'self'],
    'p': ['p', STYLE],
    'poem': ['blockquote', POEM],
    'subtitle': ['h2', STYLE],
    'cite': ['blockquote', 'self'],
    'empty-line': ['br'],
    'table': ['table', TABLE],
    'text-author': ['p', STYLE],
}

POEM['epigraph'].push(SECTION)

const BODY = {
    'image': 'image',
    'title': ['section', {
        'p': ['h1', STYLE],
        'empty-line': ['br'],
    }],
    'epigraph': ['section', SECTION],
    'section': ['section', SECTION],
}

const BODY_CHILD_NAMES = new Set(Object.keys(BODY))

const STYLE_CSS = `@namespace epub "http://www.idpf.org/2007/ops";
body > img, section > img {
    display: block;
    margin: auto;
}
.title h1 {
    text-align: center;
}
body > section > .title, body.notesBodyType > .title {
    margin: 3em 0;
}
body.notesBodyType > section .title h1 {
    text-align: start;
}
body.notesBodyType > section .title {
    margin: 1em 0;
}
p {
    text-indent: 1em;
    margin: 0;
}
:not(p) + p, p:first-child {
    text-indent: 0;
}
.poem p {
    text-indent: 0;
    margin: 1em 0;
}
.text-author, .date {
    text-align: end;
}
.text-author:before {
    content: "—";
}
table {
    border-collapse: collapse;
}
td, th {
    padding: .25em;
}
a[epub|type~="noteref"] {
    font-size: .75em;
    vertical-align: super;
}
body:not(.notesBodyType) > .title, body:not(.notesBodyType) > .epigraph {
    margin: 3em 0;
}`

const template = html => `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
    <head><style type="text/css">${STYLE_CSS}</style></head>
    <body>${html}</body>
</html>`

const dataID = 'data-foliate-id'

const getElementByXmlId = (root, id) => {
    if (!id || !root) return null
    if (typeof root.getElementById === 'function') {
        const byId = root.getElementById(id)
        if (byId) return byId
    }
    try {
        return root.querySelector(`[id="${CSS.escape(id)}"]`)
    } catch {
        return null
    }
}

const getBinaryId = el => {
    const href = el.getAttributeNS(NS.XLINK, 'href') || el.getAttribute('href')
    if (!href) return ''
    const hash = href.indexOf('#')
    return hash >= 0 ? href.slice(hash + 1) : ''
}

const getImageSrc = el => {
    const href = el.getAttributeNS(NS.XLINK, 'href') || el.getAttribute('href')
    if (!href) return 'data:,'
    const id = getBinaryId(el)
    return id ? FB2_BINARY_PREFIX + id : href
}

const decodeBase64 = text => {
    const raw = (text ?? '').replace(/\s+/g, '')
    if (!raw) return new Uint8Array()
    const decoded = atob(raw)
    const bytes = new Uint8Array(decoded.length)
    for (let i = 0; i < decoded.length; i++) {
        bytes[i] = decoded.charCodeAt(i)
    }
    return bytes
}

const collectIds = el => {
    const ids = []
    if (el.id) ids.push(el.id)
    for (const node of el.querySelectorAll('[id]')) {
        if (node.id) ids.push(node.id)
    }
    return ids
}

const nestedTitleId = (titleEl, index) => titleEl.id || `foliate-${index}`

const getSectionTitle = el => normalizeWhitespace(
    getElementText(el.querySelector('title, subtitle, p'))
        || (el.nodeName === 'title' ? el.textContent : ''),
)

const getNestedTitles = el => Array.from(
    el.querySelectorAll(':scope > section > title'),
    (titleEl, index) => ({
        title: getElementText(titleEl),
        id: nestedTitleId(titleEl, index),
        index,
    }),
)

class FB2Converter {
    constructor(fb2) {
        this.fb2 = fb2
        this.doc = document.implementation.createDocument(NS.XHTML, 'html')
    }
    image(node) {
        const el = this.doc.createElement('img')
        el.alt = node.getAttribute('alt')
        el.title = node.getAttribute('title')
        el.setAttribute('src', getImageSrc(node))
        return el
    }
    anchor(node) {
        const el = this.convert(node, { 'a': ['a', STYLE] })
        el.setAttribute('href', node.getAttributeNS(NS.XLINK, 'href'))
        if (node.getAttribute('type') === 'note')
            el.setAttributeNS(NS.EPUB, 'epub:type', 'noteref')
        return el
    }
    stanza(node) {
        const el = this.convert(node, {
            'stanza': ['p', {
                'title': ['header', {
                    'p': ['strong', STYLE],
                    'empty-line': ['br'],
                }],
                'subtitle': ['p', STYLE],
            }],
        })
        for (const child of node.children) if (child.nodeName === 'v') {
            el.append(this.doc.createTextNode(child.textContent))
            el.append(this.doc.createElement('br'))
        }
        return el
    }
    convert(node, def) {
        if (node.nodeType === 3) return this.doc.createTextNode(node.textContent)
        if (node.nodeType === 4) return this.doc.createCDATASection(node.textContent)
        if (node.nodeType === 8) return this.doc.createComment(node.textContent)

        const d = def?.[node.nodeName]
        if (!d) return null
        if (typeof d === 'string') return this[d](node)

        const [name, opts, attrs] = d
        const el = this.doc.createElement(name)

        if (node.id) el.id = node.id
        el.classList.add(node.nodeName)

        if (Array.isArray(attrs)) for (const attr of attrs) {
            const value = node.getAttribute(attr)
            if (value) el.setAttribute(attr, value)
        }

        const childDef = opts === 'self' ? def : opts
        let child = node.firstChild
        while (child) {
            const childEl = this.convert(child, childDef)
            if (childEl) el.append(childEl)
            child = child.nextSibling
        }
        return el
    }
}

const parseXML = async blob => {
    const buffer = await blob.arrayBuffer()
    const str = new TextDecoder('utf-8').decode(buffer)
    const parser = new DOMParser()
    const doc = parser.parseFromString(str, MIME.XML)
    const encoding = doc.xmlEncoding
        || str.match(/^<\?xml\s+version\s*=\s*["']1.\d+"\s+encoding\s*=\s*["']([A-Za-z0-9._-]*)["']/)?.[1]
    if (encoding && encoding.toLowerCase() !== 'utf-8') {
        const encoded = new TextDecoder(encoding).decode(buffer)
        return parser.parseFromString(encoded, MIME.XML)
    }
    return doc
}

const assignNestedTitleIds = (sourceEl, convertedEl) => {
    const originals = sourceEl.querySelectorAll(':scope > section > title')
    const converted = convertedEl.querySelectorAll(':scope > section > .title')
    const count = Math.min(originals.length, converted.length)
    for (let index = 0; index < count; index++) {
        const el = converted[index]
        el.setAttribute(dataID, String(index))
        if (!el.id) el.id = nestedTitleId(originals[index], index)
    }
}

const createLazySection = ({ sourceEl, convert, urls, linear }) => {
    let convertedEl
    let html
    let blobUrl

    const ensureConverted = () => {
        if (convertedEl) return convertedEl
        convertedEl = convert()
        if (convertedEl && sourceEl) assignNestedTitleIds(sourceEl, convertedEl)
        return convertedEl
    }

    const getHtml = () => {
        if (html) return html
        const el = ensureConverted()
        html = template(el ? el.outerHTML : '')
        return html
    }

    return {
        linear,
        getHtml,
        load: () => {
            if (!blobUrl) {
                blobUrl = URL.createObjectURL(new Blob([getHtml()], { type: MIME.XHTML }))
                urls.push(blobUrl)
            }
            return blobUrl
        },
        createDocument: () => new DOMParser().parseFromString(getHtml(), MIME.XHTML),
    }
}

export const makeFB2 = async blob => {
    const book = {}
    const doc = await parseXML(blob)
    const converter = new FB2Converter(doc)
    const binaryCache = new Map()
    const urls = []

    const $ = x => doc.querySelector(x)
    const $$ = x => [...doc.querySelectorAll(x)]
    const getPerson = el => {
        const nick = getElementText(el.querySelector('nickname'))
        if (nick) return nick
        const first = getElementText(el.querySelector('first-name'))
        const middle = getElementText(el.querySelector('middle-name'))
        const last = getElementText(el.querySelector('last-name'))
        const name = [first, middle, last].filter(x => x).join(' ')
        const sortAs = last
            ? [last, [first, middle].filter(x => x).join(' ')].join(', ')
            : null
        return { name, sortAs }
    }
    const getDate = el => el?.getAttribute('value') ?? getElementText(el)
    const annotation = $('title-info annotation')
    book.metadata = {
        title: getElementText($('title-info book-title')),
        identifier: getElementText($('document-info id')),
        language: getElementText($('title-info lang')),
        author: $$('title-info author').map(getPerson),
        translator: $$('title-info translator').map(getPerson),
        contributor: $$('document-info author').map(getPerson)
            .concat($$('document-info program-used').map(getElementText))
            .map(x => Object.assign(typeof x === 'string' ? { name: x } : x,
                { role: 'bkp' })),
        publisher: getElementText($('publish-info publisher')),
        published: getDate($('title-info date')),
        modified: getDate($('document-info date')),
        description: annotation ? converter.convert(annotation,
            { annotation: ['div', SECTION] }).innerHTML : null,
        subject: $$('title-info genre').map(getElementText),
    }

    book.getBinary = id => {
        if (!id) return null
        if (binaryCache.has(id)) return binaryCache.get(id)
        const bin = getElementByXmlId(doc, id)
        if (!bin) return null
        const result = {
            type: bin.getAttribute('content-type') || 'application/octet-stream',
            bytes: decodeBase64(bin.textContent),
        }
        binaryCache.set(id, result)
        return result
    }

    const coverImage = $('coverpage image')
    book.getCover = () => {
        if (!coverImage) return null
        const binary = book.getBinary(getBinaryId(coverImage))
        if (!binary?.bytes?.length) return null
        return new Blob([binary.bytes], { type: binary.type })
    }

    const bodies = Array.from(doc.querySelectorAll('body'))
    const sectionSources = []
    const firstBody = bodies[0]
    if (firstBody) {
        for (const child of firstBody.children) {
            if (!BODY_CHILD_NAMES.has(child.nodeName)) continue
            sectionSources.push({
                sourceEl: child,
                titles: getNestedTitles(child),
                ids: collectIds(child),
                title: getSectionTitle(child),
                size: (child.textContent ?? '').length,
                convert: () => converter.convert(child, BODY),
            })
        }
    }
    for (const body of bodies.slice(1)) {
        sectionSources.push({
            sourceEl: body,
            titles: [],
            ids: collectIds(body),
            title: getSectionTitle(body),
            size: (body.textContent ?? '').length,
            linear: 'no',
            convert: () => {
                const converted = converter.convert(body, { body: ['body', BODY] })
                converted?.classList.add('notesBodyType')
                return converted
            },
        })
    }

    const idMap = new Map()
    const sectionData = sectionSources.map((source, index) => {
        const section = createLazySection({
            sourceEl: source.sourceEl,
            convert: source.convert,
            urls,
            linear: source.linear,
        })
        for (const id of source.ids) idMap.set(id, index)
        return {
            ...section,
            ids: source.ids,
            title: source.title,
            titles: source.titles,
            size: source.size,
        }
    })

    book.sections = sectionData.map((section, index) => ({
        id: index,
        load: section.load,
        createDocument: section.createDocument,
        getHtml: section.getHtml,
        size: section.size,
        linear: section.linear,
    }))

    book.toc = sectionData.map(({ title, titles }, index) => {
        const file = `${index}.html`
        return {
            label: title,
            href: file,
            subitems: titles?.length ? titles.map(({ title: label, id }) => ({
                label,
                href: `${file}#${id}`,
            })) : null,
        }
    }).filter(item => item)

    book.resolveHref = href => {
        const [a, b] = href.split('#')
        return a
            ? {
                index: Number(a.replace(/\.html$/i, '')),
                anchor: docEl => b
                    ? docEl.getElementById(b) || docEl.querySelector(`[${dataID}="${b}"]`)
                    : null,
            }
            : { index: idMap.get(b), anchor: docEl => docEl.getElementById(b) }
    }
    book.splitTOCHref = href => href?.split('#')?.map(x => Number(x)) ?? []
    book.getTOCFragment = (fragmentDoc, id) =>
        fragmentDoc.getElementById(id) || fragmentDoc.querySelector(`[${dataID}="${id}"]`)

    book.destroy = () => {
        for (const url of urls) URL.revokeObjectURL(url)
        urls.length = 0
        binaryCache.clear()
    }
    return book
}
