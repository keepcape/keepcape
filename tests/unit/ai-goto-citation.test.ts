import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { activateWorkspaceTabForResource } from '@/ai/chat/gotoCitation'
import { buildHtmlCitationLocation } from '@/mediaTypes/html/citation/registerHtmlCitation'
import { buildPdfCitationLocation } from '@/mediaTypes/pdf/citation/registerPdfCitation'
import { findCollapsedSnippet, remapOffsetsToLiveText } from '@/mediaTypes/html/search/htmlSearchRange'
import { useWorkspaceStore } from '@/stores'

describe('activateWorkspaceTabForResource', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('activates the tab that owns the document', () => {
    const workspace = useWorkspaceStore()
    const firstColumnId = workspace.columns[0]!.id
    const firstTabId = workspace.columns[0]!.tabIds[0]!
    workspace.updateTab(firstTabId, { payload: { simpleId: 'doc-a' } })

    const secondColumnId = workspace.addColumn()
    const secondTabId = workspace.columns.find((column) => column.id === secondColumnId)!.tabIds[0]!
    workspace.updateTab(secondTabId, { payload: { simpleId: 'doc-b' } })
    expect(workspace.activeColumnId).toBe(secondColumnId)

    expect(activateWorkspaceTabForResource(workspace, 'doc-a')).toBe(true)
    expect(workspace.activeColumnId).toBe(firstColumnId)
    expect(workspace.getColumn(firstColumnId)?.activeTabId).toBe(firstTabId)
  })

  it('returns false when the document is not open', () => {
    const workspace = useWorkspaceStore()
    expect(activateWorkspaceTabForResource(workspace, 'missing')).toBe(false)
  })
})

describe('buildHtmlCitationLocation', () => {
  it('anchors the jump to the matching element instead of the chapter start', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>Intro paragraph.</p><p>The cited sentence lives here.</p>'
    const cited = 'The cited sentence lives here.'
    const liveText = root.textContent ?? ''
    const start = liveText.indexOf(cited)
    expect(start).toBeGreaterThan(0)
    const { location, range } = buildHtmlCitationLocation('chapter-2.xhtml', root, {
      startTextOffset: start,
      endTextOffset: start + cited.length,
      snippet: cited,
    })
    expect(range?.toString()).toContain('cited sentence')
    expect(location.tagName?.toLowerCase()).toBe('p')
    expect(location.tagIndex).toBeGreaterThan(0)
    expect(location.textOffset).toBe(0)
    expect(location.current).toBeUndefined()
  })

  it('maps a whitespace-collapsed snippet onto live text', () => {
    const live = 'Hello\nworld from the book'
    const found = findCollapsedSnippet(live, 'Hello world from the book', 0)
    expect(found?.start).toBe(0)
    expect(remapOffsetsToLiveText(live, 80, 5, 'Hello world')).toEqual(
      expect.objectContaining({ start: 0 }),
    )
  })
})

describe('buildPdfCitationLocation', () => {
  it('uses page unit and fileIndex as a 1-based page, not a text offset', () => {
    const location = buildPdfCitationLocation({
      fileIndex: 11,
      snippet: 'cited sentence',
    })
    expect(location?.unit).toBe('page')
    expect(location?.current).toBe(12)
    expect(location?.url).toBe('12.pdf')
    expect(location?.textOffset).toBeUndefined()
  })

  it('prefers an explicit page number over fileIndex', () => {
    const location = buildPdfCitationLocation({
      pageNumber: 3,
      fileIndex: 11,
      url: '3.pdf',
    })
    expect(location?.current).toBe(3)
    expect(location?.url).toBe('3.pdf')
  })
})
