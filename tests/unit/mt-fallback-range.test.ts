import { afterEach, describe, expect, it } from 'vitest'
import { MTTAG } from '@foxycape/core/kernal'
import { contentRangeToDomRange } from '@/mediaTypes/html/marker/HtmlTextHighlighter'
import { pickResolvableHtmlContentRange } from '@/mediaTypes/html/marker/htmlMarkLocation'
import { resolveIndexedAnchor } from '@/mediaTypes/html/fulltext/indexedAnchor'
import {
  buildClampedNonMtRange,
  buildMtFallbackContentRange,
  findAncestorMt,
} from '@/mediaTypes/html/fulltext/mtFallbackRange'

const mount = (html: string) => {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('mtFallbackRange', () => {
  it('maps a selection inside MT to the source line, not MT', () => {
    const root = mount(
      '<p><a href="catalog.html#sub23" data-initial-index="56"><st data-initial-index="56">巴适的天府之国</st></a><mt data-mt-initial-index="56">A truly perfect land of abundance</mt></p>',
    )
    const mt = root.querySelector('mt')
    const source = root.querySelector('st')
    expect(mt?.firstChild).toBeTruthy()
    const range = document.createRange()
    range.setStart(mt!.firstChild!, 0)
    range.setEnd(mt!.firstChild!, mt!.textContent!.length)
    expect(findAncestorMt(range.startContainer)?.tagName.toLowerCase()).toBe('mt')

    const fallback = buildMtFallbackContentRange(range, root)
    expect(fallback).toBeTruthy()
    expect(fallback!.start.tagName.toLowerCase()).not.toBe('mt')
    const restored = contentRangeToDomRange(document, root, fallback!)
    expect(restored?.toString()).toContain('巴适的天府之国')
    expect(source?.contains(restored?.startContainer ?? document.createTextNode(''))).toBe(true)
  })

  it('resolves the source fallback when the MT range no longer exists', () => {
    const root = mount(
      '<p><st data-initial-index="1">原文标题</st><mt data-mt-initial-index="1">Translated title</mt></p>',
    )
    const mt = root.querySelector('mt')!
    const range = document.createRange()
    range.selectNodeContents(mt)
    const fallback = buildMtFallbackContentRange(range, root)
    expect(fallback).toBeTruthy()

    const primary = {
      kind: 'reflowable' as const,
      start: { tagName: MTTAG, tagIndex: 0, textOffset: 0 },
      end: { tagName: MTTAG, tagIndex: 0, textOffset: 10 },
    }
    mt.remove()
    expect(contentRangeToDomRange(document, root, primary)).toBeNull()
    const picked = pickResolvableHtmlContentRange(root, {
      contentRange: primary,
      fallbackContentRange: fallback!,
    })
    expect(picked).toEqual(fallback)
    const restored = contentRangeToDomRange(document, root, picked!)
    expect(restored?.toString()).toContain('原文标题')
  })

  it('keeps the source fallback inside the MT parent paragraph', () => {
    const root = mount(`<document class="lhx-reader-t without-margin-bottom">
<p>上一节</p>
<p class="content" data-initial-index="18">
    <b data-initial-index="19"><st>@yun云遥　</st></b><st data-initial-index="20">
    成都，印象中的成都是一座闲得淡出水的城市，摆龙门阵，喝盖碗茶，打打麻将，吃吃美食，可能人生最闲情逸致的事都可以在成都找到，有道是少不入川，老不出蜀。
  </st><mt data-mt-initial-index="20"><b>@yun Yunyao</b>: Chengdu, in my impression, is a city so idle it seems like water. Setting up a dragon gate, drinking gaiwan tea, playing mahjong, enjoying delicious food—perhaps the most leisurely and delightful things in life can be found in Chengdu. As the saying goes, 'If you are young, don't go to Sichuan; when old, don't leave Sichuan.'</mt></p>
</document>`)
    const paragraph = root.querySelector('p.content')
    const mt = root.querySelector('mt')
    expect(paragraph && mt).toBeTruthy()
    const range = document.createRange()
    range.selectNodeContents(mt!)
    expect(range.commonAncestorContainer).toBe(mt)

    const workRange = buildClampedNonMtRange(range, root)
    expect(workRange).toBeTruthy()
    expect(paragraph!.contains(workRange!.commonAncestorContainer)).toBe(true)
    expect(workRange!.commonAncestorContainer).not.toBe(root.firstElementChild)
    expect(workRange!.toString()).toContain('@yun云遥')
    expect(workRange!.toString()).toContain('少不入川')
    expect(workRange!.toString()).not.toContain('上一节')
  })

  it('snaps a reconstructed MT bold back to the indexed source bold', () => {
    const root = mount(`<p data-initial-index="25">
  <b data-initial-index="26"><st>最佳旅游时间</st></b>
  <mt data-mt-initial-index="26"><b>Best time to visit</b></mt>
</p>`)
    const sourceBold = root.querySelector('b[data-initial-index="26"]')
    const innerBold = root.querySelector('mt b')
    const range = document.createRange()
    range.selectNodeContents(innerBold!)
    const fallback = buildMtFallbackContentRange(range, root)
    expect(fallback).toBeTruthy()
    expect(fallback!.start.tagName.toLowerCase()).toBe('b')
    expect(fallback!.end.tagName.toLowerCase()).toBe('b')
    const restored = contentRangeToDomRange(document, root, fallback!, { ignoreMtDescendants: true })
    expect(sourceBold?.contains(restored?.startContainer ?? document.createTextNode(''))).toBe(true)
    expect(restored?.toString()).toContain('最佳旅游时间')
    expect(restored?.commonAncestorContainer === sourceBold || sourceBold?.contains(restored!.commonAncestorContainer)).toBe(true)
  })

  it('snaps a mixed source-plus-MT selection to the indexed source bold', () => {
    const root = mount(`<p data-initial-index="25">
  <b data-initial-index="26"><st>最佳旅游时间</st></b>
  <mt data-mt-initial-index="26"><b>Best time to visit</b></mt>
</p>`)
    const sourceText = root.querySelector('st')!.firstChild as Text
    const mtText = root.querySelector('mt b')!.firstChild as Text
    const range = document.createRange()
    range.setStart(sourceText, 0)
    range.setEnd(mtText, mtText.data.length)
    const fallback = buildMtFallbackContentRange(range, root)
    expect(fallback).toBeTruthy()
    expect(fallback!.start.tagName.toLowerCase()).toBe('b')
    const restored = contentRangeToDomRange(document, root, fallback!, { ignoreMtDescendants: true })
    expect(restored?.toString()).toContain('最佳旅游时间')
    expect(restored?.toString()).not.toContain('Best time')
  })

  it('keeps a pre-translation B index on the original B after MT inserts another B', () => {
    const root = mount(`<p>
  <b data-initial-index="1">第一章</b>
  <b data-initial-index="26">最佳旅游时间</b>
</p>`)
    const second = root.querySelector('b[data-initial-index="26"]')!
    const oldRange = {
      kind: 'reflowable' as const,
      start: { tagName: 'B', tagIndex: 1, textOffset: 0 },
      end: { tagName: 'B', tagIndex: 1, textOffset: 6 },
    }
    const mt = document.createElement('mt')
    mt.innerHTML = '<b>Best time to visit</b>'
    second.insertAdjacentElement('afterend', mt)
    const picked = pickResolvableHtmlContentRange(root, {
      contentRange: oldRange,
    })
    expect(picked).toEqual(oldRange)
    const restored = contentRangeToDomRange(document, root, picked!, { ignoreMtDescendants: true })
    expect(second.contains(restored?.startContainer ?? document.createTextNode(''))).toBe(true)
    expect(restored?.toString()).toContain('最佳旅游时间')
  })

  it('prefers fallback when the primary lands on a generated MT inner B', () => {
    const root = mount(`<p data-initial-index="25">
  <b data-initial-index="26"><st>最佳旅游时间</st></b>
  <mt data-mt-initial-index="26"><b>Best time to visit</b></mt>
</p>`)
    const fallback = {
      kind: 'reflowable' as const,
      start: { tagName: 'B', tagIndex: 0, textOffset: 0 },
      end: { tagName: 'B', tagIndex: 0, textOffset: 6 },
    }
    const primary = {
      kind: 'reflowable' as const,
      start: { tagName: 'B', tagIndex: 1, textOffset: 0 },
      end: { tagName: 'B', tagIndex: 1, textOffset: 4 },
    }
    const picked = pickResolvableHtmlContentRange(root, {
      contentRange: primary,
      fallbackContentRange: fallback,
    })
    expect(picked).toEqual(fallback)
  })

  it('resolves an unindexed ST to the parent bold initial index', () => {
    const root = mount(
      '<p data-initial-index="25"><b data-initial-index="26"><st>最佳旅游时间</st></b></p>',
    )
    const st = root.querySelector('st')
    expect(resolveIndexedAnchor(st, root)?.getAttribute('data-initial-index')).toBe('26')
  })
})
