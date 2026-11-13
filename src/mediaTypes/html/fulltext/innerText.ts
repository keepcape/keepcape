import { ElementInitialNumberName, ElementMtInitialNumberName, MTTAG, STTAG } from '@foxycape/core/kernal'
import { compareTagName } from '@foxycape/core/kernal/html/finder'

/** 块级元素标签名集合（HTML5 默认 display: block 的元素） */
export const BLOCK_TAGS = new Set([
    "address",
    "article",
    "aside",
    "blockquote",
    "details",
    "dialog",
    "dd",
    "div",
    "dl",
    "dt",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hgroup",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "table",
    "tbody",
    "td",
    "tfoot",
    "th",
    "thead",
    "tr",
    "ul",
])

/** 不参与翻译 / 可见文本抽取时跳过的整棵子树 */
export const EXCLUDED_TAGS = new Set([
    "script",
    "style",
    "noscript",
    "template",
    "svg",
    "canvas",
    "iframe",
    "object",
    "embed",
    "audio",
    "video",
    "picture",
    "pre",
])

const isBlockElement = (el: Element): boolean => {
    const name = el.tagName?.toLowerCase() ?? ""
    return BLOCK_TAGS.has(name)
}

const isBrElement = (el: Element): boolean => compareTagName(el.tagName, "BR")

const isSkippedSubtreeRoot = (el: Element): boolean =>
    EXCLUDED_TAGS.has(el.tagName?.toLowerCase() ?? "")

/**
 * 从 Text 节点向上，在 `fence` 子树内找「最近块级祖先」；若无则落到 `fence`。
 */
const nearestBlockContainer = (text: Text, fence: Element): Element => {
    let n: Node | null = text
    while (n) {
        if (n === fence) {
            return fence
        }
        if (n.nodeType === Node.ELEMENT_NODE) {
            const el = n as Element
            if (isBlockElement(el)) {
                return el
            }
        }
        n = n.parentNode
    }
    return fence
}

const structuralBreakBetweenTexts = (prev: Text | null, curr: Text, fence: Element): boolean => {
    if (prev === null) {
        return false
    }
    return nearestBlockContainer(prev, fence) !== nearestBlockContainer(curr, fence)
}

type CollectItem = { kind: "text"; node: Text } | { kind: "br"; node: Element }

const collectInDocumentOrder = (root: Element, ignoreTags?: string[]): CollectItem[] => {
    const out: CollectItem[] = []
    const ignoredExtra =
        ignoreTags && ignoreTags.length > 0
            ? new Set(ignoreTags.map((t) => t.trim().toLowerCase()).filter(Boolean))
            : null

    const shouldSkipSubtree = (el: Element): boolean => {
        if (isSkippedSubtreeRoot(el)) {
            return true
        }
        const name = el.tagName?.toLowerCase() ?? ""
        return ignoredExtra?.has(name) ?? false
    }

    const visit = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) {
            out.push({ kind: "text", node: node as Text })
            return
        }
        if (node.nodeType !== Node.ELEMENT_NODE) {
            return
        }
        const el = node as Element
        if (!root.contains(el)) {
            return
        }
        if (shouldSkipSubtree(el)) {
            return
        }
        if (isBrElement(el)) {
            out.push({ kind: "br", node: el })
            return
        }
        const children = el.childNodes
        for (let i = 0; i < children.length; i++) {
            visit(children[i])
        }
    }

    visit(root)
    return out
}

export class TextLine {
    constructor(
        public start: Node,
        public end: Node,
        public text: string,
        /**
         * 本行在「按文档顺序拼接各行 `text`」所得字符串中的起始索引（等于前面所有行的 `text.length` 之和；
         * 与 {@link String.length} 同为 UTF-16 码元计数）。
         */
        public startTextOffset: number,
        /**
         * 本行 `text` 在文档顺序下对应的节点（当前实现均为 {@link Text}），与 {@link start} / {@link end} 为其中首尾；
         * 多节点表示该行文本来自多个相邻 `Text`（或经「纯空白吸收」拼入的前序节点）。
         */
        public nodes: Node[],
    ) {

    }
}

/** 本行在扁平化文本中的结束偏移（开区间端点，等于下一行 {@link TextLine.startTextOffset}） */
export const getLineEndTextOffset = (line: TextLine) => line.startTextOffset + line.text.length

/**
 * 查找包含 `offset` 的 {@link TextLine}；若无包含行，则返回与 `offset` 距离最近的行。
 */
export const findClosestTextLine = (lines: TextLine[], offset: number): TextLine | undefined => {
    if (lines.length === 0) {
        return undefined
    }
    const safeOffset = Math.max(0, offset)

    const containing = lines.find(
        (line) =>
            safeOffset >= line.startTextOffset &&
            safeOffset < getLineEndTextOffset(line),
    )
    if (containing) {
        return containing
    }

    const exactStart = lines.find((line) => line.startTextOffset === safeOffset)
    if (exactStart) {
        return exactStart
    }

    let closest = lines[0]
    let minDistance = Infinity
    for (const line of lines) {
        const lineStart = line.startTextOffset
        const lineEnd = getLineEndTextOffset(line)
        const distance =
            safeOffset < lineStart ? lineStart - safeOffset : safeOffset > lineEnd ? safeOffset - lineEnd : 0
        if (distance < minDistance) {
            minDistance = distance
            closest = line
        }
    }
    return closest
}

/**
 * 本行末尾 DOM 锚点：`end` 为元素则直接采用；为文本且 trim 非空则用 `end`；
 * 否则从 `nodes` 从后往前找首个 trim 非空的文本节点。
 */
const findLineEndAnchorNode = (line: TextLine): Node | null => {
    const end = line.end
    if (end.nodeType === Node.ELEMENT_NODE) {
        return end
    }
    if (end.nodeType === Node.TEXT_NODE) {
        const t = end as Text
        if (t.data?.trim()) {
            return end
        }
    }
    for (let j = line.nodes.length - 1; j >= 0; j--) {
        const n = line.nodes[j]
        if (n.nodeType === Node.TEXT_NODE) {
            const t = n as Text
            if (t.data?.trim()) {
                return n
            }
        }
    }
    return null
}

/**
 * 从 `nodes` 从前往后找首个 trim 非空的文本节点。
 */
export const findNonWhitespaceStartNode = (nodes: Node[]): Node => {
    const start = nodes[0]
    if (start.textContent?.trim()) {
        return start;
    }
    for (let i = 1; i < nodes.length; i++) {
        const node = nodes[i];
        if (node?.textContent?.trim()) {
            return node;
        }
    }
    //如果找不到，则返回第一个节点
    return start;
}

/**
 * 从 `nodes` 从后往前找首个 trim 非空的文本节点。
 */
export const findNonWhitespaceEndNode = (nodes: Node[]): Node => {
    const end = nodes[nodes.length - 1]
    if (end.textContent?.trim()) {
        return end;
    }
    for (let i = nodes.length - 2; i >= 0; i--) {
        const node = nodes[i];
        if (node?.textContent?.trim()) {
            return node;
        }
    }
    //如果找不到，则返回最后一个节点
    return end;
}

/**
 * 从 `nodes` 从前往后找首个 trim 非空的文本节点的父元素。
 * @param rootElement 根元素
 * @param textLine 文本行
 * @param preferMT 是否优先查找译文节点
 * @returns 
 */
export const findNonWhitespaceStartElement = (rootElement: Element, textLine: TextLine, preferMT?: boolean): Element => {
    let startElement: Element;
    if (textLine.start.textContent?.trim()) {
        startElement = textLine.start.nodeType == Node.TEXT_NODE ? textLine.start.parentElement as Element : textLine.start as Element;
    }
    if (!startElement) {
        for (const node of textLine.nodes) {
            if (node.textContent?.trim()) {
                startElement = node.nodeType == Node.TEXT_NODE ? node.parentElement as Element : node as Element;
                break;
            }
        }
    }
    if (startElement && preferMT) {
        //如果已经是译文节点，则直接返回
        if (compareTagName(startElement.tagName, MTTAG)) {
            return startElement;
        }
        const index = startElement.getAttribute(ElementInitialNumberName);
        if (index) {
            const mtElement = rootElement.querySelectorAll("[" + ElementMtInitialNumberName + "=\"" + index + "\"]")[0] as Element;
            if (mtElement) {
                return mtElement;
            }
        }
    }
    return startElement;
}

/**
 * 从 `nodes` 从后往前找首个 trim 非空的文本节点的父元素。
 * @param rootElement 根元素
 * @param textLine 文本行
 * @param textLine 文本行
 * @param preferMT 是否优先查找译文节点
 * @returns 
 */
export const findNonWhitespaceEndElement = (rootElement: Element, textLine: TextLine, preferMT?: boolean): Element => {
    let endElement: Element;
    if (textLine.end.textContent?.trim()) {
        endElement = textLine.end.nodeType == Node.TEXT_NODE ? textLine.end.parentElement as Element : textLine.end as Element;
    }
    if (!endElement) {
        for (let i = textLine.nodes.length - 2; i >= 0; i--) {
            const node = textLine.nodes[i];
            if (node?.textContent?.trim()) {
                endElement = node.nodeType == Node.TEXT_NODE ? node.parentElement as Element : node as Element;
                break;
            }
        }
    }
    if (endElement && preferMT) {
        //如果已经是译文节点，则直接返回
        if (compareTagName(endElement.tagName, MTTAG)) {
            return endElement;
        }
        //如果不是译文节点，则查找译文节点
        const index = endElement.getAttribute(ElementInitialNumberName);
        if (index) {
            const mtElement = rootElement.querySelectorAll("[" + ElementMtInitialNumberName + "=\"" + index + "\"]")[0] as Element;
            if (mtElement) {
                return mtElement;
            }
        }
    }
    return endElement;
}

export const PRESERVED_INLINE_TAGS = new Set([
    "a",
    "b",
    "strong",
    "em",
    "i",
    "u",
    "s",
    "sup",
    "sub",
    "code",
    "mark",
])

/**
 * 全文翻译 `<mt>` 插入所用的参考元素：译文节点紧跟在该元素的 `afterend`。
 * 若行末在会重建的行内标签（`<a>` / `<b>` 等）内，提到最外层之后，
 * 避免 `<mt>` 嵌进原文格式标签、配对索引落空。
 */
export const findWrappingAnchor = (node: Node | null): Element | null => {
    let current: Element | null =
        node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement ?? null
    while (current) {
        if (compareTagName(current.tagName, 'A')) {
            return current
        }
        current = current.parentElement
    }
    return null
}

export const findWrappingPreservedInline = (node: Node | null): Element | null => {
    let found: Element | null = null
    let current: Element | null =
        node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement ?? null
    while (current) {
        const name = current.tagName.toLowerCase()
        if (BLOCK_TAGS.has(name)) {
            break
        }
        if (PRESERVED_INLINE_TAGS.has(name)) {
            found = current
        }
        current = current.parentElement
    }
    return found
}

export const getInsertAfterElementForTranslate = (line: TextLine): Element | null => {
    const anchor = findLineEndAnchorNode(line)
    if (!anchor) {
        return null
    }
    const el =
        anchor.nodeType === Node.ELEMENT_NODE ? (anchor as Element) : (anchor as Text).parentElement
    if (!el) {
        return null
    }
    return findWrappingAnchor(el) ?? findWrappingPreservedInline(el) ?? el
}

const isLeakedTranslationAnchor = (el: Element, href: string | null): boolean => {
    if (!compareTagName(el.tagName, 'A')) {
        return false
    }
    if (el.getAttribute('id')?.trim()) {
        return false
    }
    if ((el.getAttribute('href') ?? '') !== (href ?? '')) {
        return false
    }
    for (const child of [...el.childNodes]) {
        if (child.nodeType === Node.TEXT_NODE) {
            continue
        }
        if (child.nodeType !== Node.ELEMENT_NODE) {
            return false
        }
        const name = (child as Element).tagName
        if (!compareTagName(name, STTAG) && !compareTagName(name, MTTAG)) {
            return false
        }
    }
    return true
}

/**
 * Repair leftover nested-`<a>` artifacts: empty `<mt>` inside the source
 * link, and sibling `<a><st>translation</st></a>` split out by the browser.
 */
export const sanitizeTranslateAnchorArtifacts = (insertAfterEl: Element): void => {
    const source =
        compareTagName(insertAfterEl.tagName, 'A')
            ? insertAfterEl
            : findWrappingAnchor(insertAfterEl)
    if (!source) {
        return
    }
    for (const mt of [...source.querySelectorAll(MTTAG)]) {
        if ((mt.textContent ?? '').trim()) {
            source.insertAdjacentElement('afterend', mt)
        }
        else {
            mt.remove()
        }
    }
    const href = source.getAttribute('href')
    let sibling = source.nextElementSibling
    while (sibling) {
        const next = sibling.nextElementSibling
        if (compareTagName(sibling.tagName, MTTAG)) {
            break
        }
        if (isLeakedTranslationAnchor(sibling, href)) {
            sibling.remove()
            sibling = next
            continue
        }
        break
    }
}

/**
 * `true` 表示仅含排版用空白（无可见字符）；这类片段在「结构分界 / `<br>`」处单独成行没有阅读意义。
 */
const isBlankInterElementWhitespace = (segment: string) =>
    segment.length > 0 && segment.trim() === ""

const textLineCache = new Map<Element, Map<string, TextLine[]>>();

const getTextLineCacheKey = (ignoreTags?: string[]) => ignoreTags?.join(",") ?? "";

const writeTextLineCache = (element: Element, ignoreTags: string[] | undefined, lines: TextLine[]) => {
    const cacheKey = getTextLineCacheKey(ignoreTags);
    let byKey = textLineCache.get(element);
    if (!byKey) {
        byKey = new Map();
        textLineCache.set(element, byKey);
    }
    byKey.set(cacheKey, lines);
};

/** 行内 DOM 锚点是否仍挂载在文档树中 */
export const isTextLineDomValid = (line: TextLine | undefined | null): boolean => {
    if (!line) {
        return false;
    }
    return line.start.isConnected && line.end.isConnected;
};

/**
 * 类似 innerText 的「可读分段」：**块级上下文变化**或 **`<br>`**会结束一行，但不会在 `Line.text` 里**插入**换行符。
 *
 * **字面换行**仅看整个文本节点 **是否以 `\n` 结尾**：只有末尾的 `\n` 会结束当前分组并 `flush`；节点内出现在**开头或中间**的 `\n` 不会拆行，只作为普通字符留在当前行的 `text` 里。
 *
 * **块级分界 / `<br>`** 若在刷行时该行内容 **trim 后为「纯排版空白」（由标签间格式化产生）**，不会单独成组，而把该片段**拼到下一段正文开头**，从而避免大量「单行一个空格/换行」的分组；`join("")` 顺序仍与各 Text 节点的 `nodeValue` 顺序一致。
 *
 * `lines.map((l) => l.text).join("")` 等于**按文档顺序**拼接所有未被 {@link EXCLUDED_TAGS} 跳过的文本（与跳过不可见节点后的 `textContent` 一致）；各行 {@link TextLine.startTextOffset} 即该行在该拼接串中的起始位置。
 *
 * @param ignoreTags 额外按标签名跳过的子树根（不区分大小写），行为与 {@link EXCLUDED_TAGS} 相同：整棵子树不参与分段。
 */
export const getLines = (element: Element, ignoreTags?: string[], allowCache?: boolean): TextLine[] => {
    const cacheKey = getTextLineCacheKey(ignoreTags);
    const cachedLines = textLineCache.get(element)?.get(cacheKey);
    if (cachedLines && allowCache) {
        return cachedLines;
    }
    const linesOut: TextLine[] = []
    const items = collectInDocumentOrder(element, ignoreTags)

    /** 上一轮结构/br 吸收的「仅占位空白」，须拼到下一条 Text 的开头 */
    let pendingPrefixFromAbsorb = ""
    /** 与 {@link pendingPrefixFromAbsorb} 对应的文本节点（文档顺序） */
    let pendingNodesFromAbsorb: Text[] = []

    let lineBuf = ""
    let lineStart: Node | null = null
    let lineEnd: Node | null = null
    /** 当前行 `lineBuf` 对应的文本节点（文档顺序，与 pending 合并后的拼接一致） */
    let lineNodes: Text[] = []
    let flattenedTextCursor = 0
    let prevText: Text | null = null

    const emitLine = (start: Node | null, end: Node | null, payload: string, anchor: Node, nodes: Text[]) => {
        const s = start ?? anchor
        linesOut.push(new TextLine(s, end ?? anchor, payload, flattenedTextCursor, [...nodes]))
        flattenedTextCursor += payload.length
    }

    /** 结构分界、`br`：纯排版空白不写独立行 */
    const flushStructuralOrBr = (anchor: Node) => {
        const merged = pendingPrefixFromAbsorb + lineBuf
        pendingPrefixFromAbsorb = ""
        lineBuf = ""
        const ls = lineStart
        const le = lineEnd
        const lnodes = lineNodes
        lineStart = lineEnd = null
        lineNodes = []

        if (merged.length === 0) {
            return
        }
        if (isBlankInterElementWhitespace(merged)) {
            pendingPrefixFromAbsorb = merged
            pendingNodesFromAbsorb = [...lnodes]
            return
        }
        emitLine(ls, le, merged, anchor, lnodes)
    }

    /** 节点字面以 `\\n` 结尾：**总是**成行（末尾 `\\n` 参与阅读分段） */
    const flushTrailingNewline = (anchor: Node) => {
        const merged = pendingPrefixFromAbsorb + lineBuf
        pendingPrefixFromAbsorb = ""
        lineBuf = ""
        const ls = lineStart
        const le = lineEnd
        const lnodes = lineNodes
        lineStart = lineEnd = null
        lineNodes = []
        emitLine(ls, le, merged, anchor, lnodes)
    }

    for (const item of items) {
        if (item.kind === "br") {
            flushStructuralOrBr(item.node)
            continue
        }

        const t = item.node
        if (structuralBreakBetweenTexts(prevText, t, element)) {
            flushStructuralOrBr(t)
        }

        const raw0 = t.nodeValue ?? ""
        const raw = pendingPrefixFromAbsorb + raw0
        pendingPrefixFromAbsorb = ""

        if (raw.length > 0) {
            if (pendingNodesFromAbsorb.length > 0) {
                if (lineStart === null) {
                    lineStart = pendingNodesFromAbsorb[0]
                }
                lineNodes.push(...pendingNodesFromAbsorb)
                pendingNodesFromAbsorb = []
            }
            if (lineStart === null) {
                lineStart = t
            }
            lineEnd = t
            lineNodes.push(t)
            lineBuf += raw
        }

        if (raw.endsWith("\n")) {
            flushTrailingNewline(t)
        }

        prevText = t
    }

    const tail = pendingPrefixFromAbsorb + lineBuf
    pendingPrefixFromAbsorb = ""
    lineBuf = ""
    if (tail.length > 0) {
        const tailNodes: Text[] = [...pendingNodesFromAbsorb, ...lineNodes]
        pendingNodesFromAbsorb = []
        lineNodes = []
        emitLine(lineStart, lineEnd, tail, element, tailNodes)
    }

    if (allowCache) {
        writeTextLineCache(element, ignoreTags, linesOut);
    }
    return linesOut;
}

const recomputedLinesWithCacheRefresh = (element: Element, ignoreTags?: string[]): TextLine[] => {
    const fresh = getLines(element, ignoreTags, false);
    writeTextLineCache(element, ignoreTags, fresh);
    return fresh;
};

/** 按扁平化偏移查找行；DOM 失效时自动重算并刷新缓存。 */
export const findTextLineByOffset = (
    element: Element,
    ignoreTags: string[] | undefined,
    offset: number,
): TextLine | undefined => {
    const pick = (lines: TextLine[]) => {
        const line = lines.find((x) => x.startTextOffset === offset);
        return line && isTextLineDomValid(line) ? line : undefined;
    };
    const fromCache = pick(getLines(element, ignoreTags, true));
    if (fromCache) {
        return fromCache;
    }
    return pick(recomputedLinesWithCacheRefresh(element, ignoreTags));
};

/** 按 DOM 节点查找行；缓存 DOM 失效时自动重算并刷新缓存。 */
export const findTextLineByDomNode = (
    element: Element,
    ignoreTags: string[] | undefined,
    node: Node,
): TextLine | undefined => {
    const pick = (lines: TextLine[]) => {
        const line = lines.find((x) => x.nodes.includes(node));
        return line && isTextLineDomValid(line) ? line : undefined;
    };
    const fromCache = pick(getLines(element, ignoreTags, true));
    if (fromCache) {
        return fromCache;
    }
    return pick(recomputedLinesWithCacheRefresh(element, ignoreTags));
};

/** 查找 `<mt>` 紧邻的前一可读行；DOM 失效时自动重算并刷新缓存。 */
export const findTextLineByMtSibling = (contentContainer: Element, mt: Element): TextLine | undefined => {
    const pick = (lines: TextLine[]) =>
        lines.find((l) => {
            const refEl = getInsertAfterElementForTranslate(l);
            return refEl?.nextElementSibling === mt ||
                (l.end.nodeType === Node.ELEMENT_NODE &&
                    (l.end as Element).nextElementSibling === mt);
        });
    const fromCache = pick(getLines(contentContainer, [MTTAG], true));
    if (fromCache && isTextLineDomValid(fromCache)) {
        return fromCache;
    }
    return pick(recomputedLinesWithCacheRefresh(contentContainer, [MTTAG]));
};

/** 按起止扁平化偏移解析行；DOM 失效时自动重算并刷新缓存。 */
export const getTextLinesByOffsets = (
    element: Element,
    ignoreTags: string[] | undefined,
    startOffset: number,
    endOffset: number,
): { startLine: TextLine; endLine: TextLine } | null => {
    const resolve = (lines: TextLine[]) => {
        const startLine = findClosestTextLine(lines, startOffset);
        const endLine = findClosestTextLine(lines, endOffset);
        if (!startLine || !endLine) {
            return null;
        }
        if (!isTextLineDomValid(startLine) || !isTextLineDomValid(endLine)) {
            return null;
        }
        return { startLine, endLine };
    };
    const fromCache = resolve(getLines(element, ignoreTags, true));
    if (fromCache) {
        return fromCache;
    }
    return resolve(recomputedLinesWithCacheRefresh(element, ignoreTags));
};

/**
 * 将元素转换为字符串
 * @param element 元素
 * @param splitor 分隔符
 * @returns 字符串
 */
export const convertToString = (element: Element, splitor?: string, ignoreTags?: string[]): string => {
    return getLines(element, ignoreTags, true)
        .map((l) => l.text)
        .join(splitor ?? "")
}
