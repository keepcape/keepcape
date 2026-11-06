import type { SpineTextFormatOptions } from '@/services/texts/ITextBuilder'
import type { FileParserSession, GenerateSummariesOptions, RelatedSegmentGeneratingCallback, Segment } from './types'

export interface ISegmentSummaryGenerator {
  /**
   * generate summaries
   * @param simpleId book simple id
   * @param options options
   * @param options.forceRetryUnfinished force retry unfinished
   * @param options.progressCallback progress callback
   * @returns summaries
   */
  generateSummaries: (simpleId: string, options?: GenerateSummariesOptions) => Promise<Segment[]>
  /**
   * get segments
   * @param simpleId book simple id
   * @param allowMaxErrorPercentage allow max error percentage
   * @returns segments
   */
  getSegments: (simpleId: string, allowMaxErrorPercentage?: number) => Promise<Segment[]>
  /** Stored rows for this book. No quality filter. */
  listStoredSegments: (simpleId: string) => Promise<Segment[]>
  getRelatedSegments: (
    simpleId: string,
    query: string,
    generatingCallback?: RelatedSegmentGeneratingCallback,
  ) => Promise<Segment[]>
  getPartialSpineText: (
    simpleId: string,
    startFileIndex: number,
    startOffset: number,
    endFileIndex: number,
    endOffset: number,
    options?: SpineTextFormatOptions,
  ) => Promise<string>
  getSpineFulltext: (
    simpleId: string,
    onExtractProgress?: (progress: { total: number; index: number; url: string; text: string }) => void,
    options?: { session?: FileParserSession; signal?: AbortSignal },
  ) => Promise<string>
}
