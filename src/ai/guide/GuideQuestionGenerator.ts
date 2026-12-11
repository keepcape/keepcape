import { JSONParser } from '@streamparser/json'
import type { IEventEmitter } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { IAccount } from '@/account'
import type { IKVStorage } from '@/storage/IKVStorage'
import { notifyOfficialQuotaExhausted } from '@/user/officialAiAccess'
import type { AiReplyLanguage } from '../chat/aiPrefs'
import { CustomError } from '@/lib/error'
import type { ILlmClient, ILlmModelProvider } from '../llm'
import { DefaultOfficialPlatformId } from '../llm/model/ILlmModelProvider'
import type { ISegmentSummaryGenerator } from '../summary/ISegmentSummaryGenerator'
import type { Segment } from '../summary/types'
import type { IGuideQuestionGenerator } from './IGuideQuestionGenerator'
import { RESOURCE_QUESTIONS_TABLE, type ResourceQuestions } from './tables'

export const GUIDE_QUESTION_TARGET_COUNT = 50
const MAX_CONTEXT_CHARS = 100_000

const questionsInflight = new Map<string, Promise<string[]>>()
const questionsProgressListeners = new Map<string, Set<(progress: number) => void>>()

export type GuideQuestionGeneratorDeps = {
  client: ILlmClient
  modelProvider: ILlmModelProvider
  kv: IKVStorage
  summaryGenerator: ISegmentSummaryGenerator
  getResponseLanguage: () => Promise<AiReplyLanguage>
  getBookTitle?: (simpleId: string) => Promise<string | undefined>
  getUser?: IAccount['getUser']
  events?: Pick<IEventEmitter, 'emit'>
}

export const resetGuideQuestionRuntime = () => {
  questionsInflight.clear()
  questionsProgressListeners.clear()
}

export const parseQuestionsJsonResponse = (content: string): string[] => {
  if (!content?.trim()) {
    return []
  }
  let raw = content.trim()
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  if (fenceMatch) {
    raw = fenceMatch[1].trim()
  }
  const parseObject = (text: string): string[] => {
    try {
      const parsed = JSON.parse(text) as unknown
      if (parsed && typeof parsed === 'object' && parsed !== null && 'questions' in parsed) {
        const questions = (parsed as { questions: unknown }).questions
        if (!Array.isArray(questions)) {
          return []
        }
        return questions
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, GUIDE_QUESTION_TARGET_COUNT)
      }
    } catch {
      //
    }
    return []
  }
  const direct = parseObject(raw)
  if (direct.length > 0) {
    return direct
  }
  const objectMatch = raw.match(/\{[\s\S]*\}/)
  return objectMatch ? parseObject(objectMatch[0]) : []
}

export const buildBookContextFromSegmentSummaries = (segments: Segment[], maxChars: number): string => {
  const blocks: string[] = []
  let total = 0
  for (const segment of segments) {
    const title = (segment.title?.trim() || 'Section').slice(0, 500)
    const summary = (segment.summary ?? '').trim()
    const block = `## ${title}\n${summary}`
    const next = total + block.length + 2
    if (next > maxChars) {
      blocks.push('... [Further sections omitted due to length limit.]')
      break
    }
    blocks.push(block)
    total = next
  }
  return blocks.join('\n\n')
}

const createQuestionStreamCountParser = (onProgress: (progress: number) => void, target: number) => {
  let completeCount = 0
  let fed = 0
  let lastReported = -1
  let parser: JSONParser

  const report = () => {
    const progress = Math.min(1, completeCount / target)
    if (progress !== lastReported) {
      lastReported = progress
      onProgress(progress)
    }
  }

  const attachParser = () => {
    parser = new JSONParser({ paths: ['$.questions.*'], emitPartialValues: true })
    parser.onValue = (info: { partial?: boolean; value?: unknown }) => {
      if (info.partial || typeof info.value !== 'string' || !info.value.trim()) {
        return
      }
      completeCount = Math.min(target, completeCount + 1)
      report()
    }
  }

  const recoverAndFeed = (full: string, done: boolean) => {
    completeCount = 0
    lastReported = -1
    fed = 0
    attachParser()
    try {
      if (full.length > 0) {
        parser.write(full)
        fed = full.length
      }
      if (done) {
        parser.end()
      }
    } catch {
      fed = 0
    }
  }

  attachParser()

  const feed = (full: string, done: boolean) => {
    try {
      if (full.length > fed) {
        parser.write(full.slice(fed))
        fed = full.length
      }
      if (done) {
        parser.end()
      }
    } catch {
      recoverAndFeed(full, done)
    }
  }

  return { feed }
}

export class GuideQuestionGenerator implements IGuideQuestionGenerator {
  private readonly memoryCache = new Map<string, string[]>()

  constructor(private readonly deps: GuideQuestionGeneratorDeps) {}

  generateQuestions = async (
    simpleId: string,
    progressCallback?: (progress: number) => void,
  ): Promise<string[]> => {
    const rid = simpleId?.trim()
    if (!rid) {
      return []
    }
    let listeners = questionsProgressListeners.get(rid)
    if (!listeners) {
      listeners = new Set()
      questionsProgressListeners.set(rid, listeners)
    }
    if (progressCallback) {
      listeners.add(progressCallback)
    }
    const notify = (progress: number) => {
      const current = questionsProgressListeners.get(rid)
      if (!current) {
        return
      }
      for (const listener of current) {
        try {
          listener(progress)
        } catch {
          //
        }
      }
    }

    let pending = questionsInflight.get(rid)
    if (!pending) {
      pending = this.runGenerateQuestionsWork(rid, notify).finally(() => {
        questionsInflight.delete(rid)
      })
      questionsInflight.set(rid, pending)
    }
    try {
      const questions = await pending
      notify(1)
      return questions
    } catch (error) {
      notify(1)
      throw error
    } finally {
      questionsProgressListeners.delete(rid)
    }
  }

  getQuestions = async (simpleId: string): Promise<string[]> => {
    const cached = this.memoryCache.get(simpleId)
    if (cached) {
      return cached
    }
    const stored = await this.deps.kv.get<ResourceQuestions | string[]>(RESOURCE_QUESTIONS_TABLE, simpleId)
    if (Array.isArray(stored) && typeof stored[0] === 'string') {
      this.memoryCache.set(simpleId, stored)
      await this.deps.kv.set<ResourceQuestions>(RESOURCE_QUESTIONS_TABLE, simpleId, { questions: stored })
      return stored
    }
    const record = stored && !Array.isArray(stored) ? stored : undefined
    if (record && Array.isArray(record.questions)) {
      this.memoryCache.set(simpleId, record.questions)
      return record.questions
    }
    return []
  }

  private runGenerateQuestionsWork = async (
    simpleId: string,
    notify: (progress: number) => void,
  ): Promise<string[]> => {
    const inuseModel = await this.deps.modelProvider.getInuseModel()
    if (inuseModel.platformId === DefaultOfficialPlatformId) {
      const user = await this.deps.getUser?.()
      if (!user?.accessToken) {
        notifyOfficialQuotaExhausted(this.deps.events, { intensity: 'dialog' })
        throw new CustomError('not login', 'no-ai-token')
      }
      if ((user.availableAITokenCount ?? 0) <= 0) {
        notifyOfficialQuotaExhausted(this.deps.events, { intensity: 'dialog' })
        throw new CustomError('no ai token', 'no-ai-token')
      }
    }
    const segments = await this.deps.summaryGenerator.getSegments(simpleId, 0.3)
    if (segments.length === 0) {
      notify(1)
      return []
    }
    notify(0)

    const language = await this.deps.getResponseLanguage()
    const bookTitle = (await this.deps.getBookTitle?.(simpleId))?.trim() || simpleId
    const bookContext = buildBookContextFromSegmentSummaries(segments, MAX_CONTEXT_CHARS)
    const system = [
      'You are preparing **starter questions** for a book-reading AI assistant. The user may not know what to ask; your output will be shown as suggested prompts they can tap before chatting.',
      'You will receive **ordered section summaries** (table-of-contents level) of one book, possibly truncated if very long.',
      'Task:',
      `- Generate **exactly ${GUIDE_QUESTION_TARGET_COUNT}** distinct, concrete, single-sentence questions a reader could ask the AI about this book.`,
      '- Cover a wide variety of **in-book** angles: main themes, definitions, how-to steps, chapter-specific details, comparisons, trade-offs, critical thinking, and applying ideas to real life.',
      '- **Also mix in action-oriented, “after reading” help** (not only recall of the text): questions where the user states a realistic constraint—time, budget, experience level, goal, or situation—and asks the AI for a plan, short itinerary, checklist, step list, or tailored advice *grounded in what the book is about.* Infer the book’s domain from the summaries (travel, money, health, career, study skills, parenting, etc.) and vary the scenarios; do not paste irrelevant templates.',
      '  • Examples of this *style* (rewrite to fit the actual book; skip if the topic does not match): a travel book → “I have 5 days—help me plan a trip that fits the ideas in this book.” A personal-finance book → “I have 50,000 (in my local currency)—sketch a simple investment or savings plan that follows the book’s approach.” A productivity book → “I can only work on this 1 hour a day for two weeks—how should I sequence the methods from the book?”',
      '- Aim for a **balanced set**: include enough of these “directly helpful” questions that the list feels useful for someone who has just read the book, while still including plenty of content-focused and conceptual questions.',
      '- Each question must be self-contained and useful; avoid useless fillers like only “explain” or “summary”.',
      '- Do not include any position / citation tags such as [f1-2-3] or [f1-2].',
      `**Question language (mandatory):** write all ${GUIDE_QUESTION_TARGET_COUNT} questions in **${language.title}(${language.code})** (the reader's app response language). The instructions are in English; the JSON string values for questions are not in English unless that language is English.`,
      'Output format (strict):',
      `- Return one JSON object only, with a single key \`"questions"\` whose value is a JSON array of **exactly ${GUIDE_QUESTION_TARGET_COUNT}** non-empty strings.`,
      '- No markdown code fences, no extra keys, no surrounding commentary.',
    ].join('\n')
    const userMessage = [`Book: "${bookTitle}" (resource: ${simpleId})`, '', 'Section summaries (reading order):', '', bookContext].join(
      '\n',
    )
    const { feed } = createQuestionStreamCountParser(notify, GUIDE_QUESTION_TARGET_COUNT)

    try {
      const response = await this.deps.client.complete(
        {
          taskId: getRandomId(true),
          platformId: inuseModel.platformId,
          model: inuseModel.model,
          purpose: 'chat',
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: userMessage },
          ],
          body: {
            stream: true,
            response_format: { type: 'json_object' },
            max_completion_tokens: 12_000,
            enable_thinking: false,
            thinking: { type: 'enabled' },
          },
        },
        {
          onChunk: async (event) => {
            feed(event.content ?? '', event.done === true)
          },
        },
      )
      if (!response?.success || response.content == null) {
        return []
      }
      const questions = parseQuestionsJsonResponse(response.content)
      if (questions.length > 0) {
        this.memoryCache.set(simpleId, questions)
        await this.deps.kv.set<ResourceQuestions>(RESOURCE_QUESTIONS_TABLE, simpleId, { questions })
      }
      return questions
    } catch (error) {
      if (error instanceof CustomError) {
        throw error
      }
      return []
    }
  }
}

export const createGuideQuestionGenerator = (deps: GuideQuestionGeneratorDeps): IGuideQuestionGenerator =>
  new GuideQuestionGenerator(deps)
