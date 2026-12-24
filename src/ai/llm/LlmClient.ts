import OpenAI from 'openai'
import type { ChatCompletionMessageParam } from 'openai/resources'
import type { IEventEmitter } from '@foxycape/core/kernal'
import { combineUrlSegments } from '@foxycape/core/kernal/common/url'
import { parseNumber } from '@foxycape/core/kernal/common/number'
import type { ILlmClient } from './ILlmClient'
import { detectModelCapability } from './ILlmClient'
import type { ContentPart, LlmToolCall } from './contentParts'
import { blockedContentMessage, isBlockedFinishReason } from './contentFilter'
import { CustomError } from '@/lib/error'
import { extractErrorPayload } from './error'
import type { IAiErrorThrower } from './IAiErrorThrower'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { isNotLoginResponse, isOutOfAvailableAITokenResponse, ResponseCode } from '@/api/ApiConstants'
import { notifyOfficialQuotaExhausted } from '@/user/officialAiAccess'
import type { NeedLoginReason } from '@/user/UserEventNames'
import { DefaultOfficialPlatformId, type ILlmModelProvider } from './model/ILlmModelProvider'
import type {
  CustomChatCompletionCreateParams,
  LlmChunkEvent,
  LlmCompleteCallbacks,
  LlmCompleteRequest,
  LlmCompleteResult,
  LlmDeps,
  PromptTokensDetails,
  ResolveModelInput,
  TokenUsage,
} from './types'

type TaskState = {
  completion?: { controller?: { abort?: () => void; signal?: { aborted?: boolean } } }
  retryCount?: number
}

type StreamToolCallSlot = {
  id?: string
  function: { name: string; arguments: string }
}

const OFFICIAL_BASE_URL = '/reader/ai/generate'
const LOGIN_REQUIRED_CODE = 34
const LOGIN_REQUIRED_FALLBACK = 'Please log in to use this feature'
const QUOTA_EXHAUSTED_FALLBACK = 'Official quota is used up'

const ANSWER_AFTER_SEARCH =
  'The book search for this turn is finished. Reply to the user in prose now. Do not emit tool calls, XML tags, or function syntax.'

const TOOL_CALL_OPEN = '<tool_call>'

const cutTrailingToolOpen = (text: string) => {
  const lower = text.toLowerCase()
  const minPrefix = '<tool'.length
  for (let size = TOOL_CALL_OPEN.length - 1; size >= minPrefix; size -= 1) {
    if (lower.endsWith(TOOL_CALL_OPEN.slice(0, size))) {
      return text.slice(0, -size)
    }
  }
  return text
}

const displayAnswerText = (content: string) => {
  const withoutClosed = content.replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '')
  const withoutTail = withoutClosed.replace(/<tool_call[\s\S]*$/i, '')
  return cutTrailingToolOpen(withoutTail)
}

const visibleAnswerText = (content: string) => displayAnswerText(content).trim()

const readChoiceText = (choice: Record<string, unknown> | undefined) => {
  const delta = choice?.delta as { content?: unknown } | undefined
  const message = choice?.message as { content?: unknown } | undefined
  if (typeof delta?.content === 'string' && delta.content) {
    return delta.content
  }
  if (typeof message?.content === 'string' && message.content) {
    return message.content
  }
  return undefined
}

const toInt = (value: unknown, fallback = 0) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value)
  }
  return parseNumber(String(value ?? ''), fallback, 'parseInt')
}

const resolveOfficialPurpose = (
  purpose: string | undefined,
  messages: ChatCompletionMessageParam[],
) => {
  if (purpose && purpose !== 'chat') {
    return purpose
  }
  const latestTurn = detectModelCapability(undefined, messages)
  return latestTurn === 'vision' ? 'vision' : (purpose ?? '')
}

export class LlmClient implements ILlmClient {
  private readonly instances = new Map<string, OpenAI>()
  private readonly tasks = new Map<string, TaskState>()

  constructor(
    private readonly deps: LlmDeps,
    private readonly modelProvider: ILlmModelProvider,
    private readonly errorThrower: IAiErrorThrower,
    private readonly events: Pick<IEventEmitter, 'emit'>,
  ) { }

  private getLoginRequiredDescription = () =>
    this.deps.locale.getText('share_require_login', LOGIN_REQUIRED_FALLBACK)

  private loginRequiredPayload = (reason?: NeedLoginReason) => ({
    code: LOGIN_REQUIRED_CODE,
    description: this.getLoginRequiredDescription(),
    ...(reason ? { reason } : {}),
  })

  private getQuotaExhaustedDescription = () =>
    this.deps.locale.getText('share_insufficient_ai_tokens', QUOTA_EXHAUSTED_FALLBACK)

  private quotaExhaustedPayload = () => ({
    code: ResponseCode.OutofAvailableAITokenCount,
    description: this.getQuotaExhaustedDescription(),
  })

  resolveModel = async (
    input?: ResolveModelInput,
    messages?: ChatCompletionMessageParam[],
  ) => {
    const capability = detectModelCapability(input, messages)
    const { platformId, model } = await this.modelProvider.getModel(capability)
    return { platformId, model, capability }
  }

  complete = async (
    request: LlmCompleteRequest,
    callbacks?: LlmCompleteCallbacks,
  ): Promise<LlmCompleteResult> => {
    const { taskId, platformId, model } = request
    if (!taskId) {
      this.errorThrower.throw('Missing taskId')
    }
    if (!platformId) {
      this.errorThrower.throw('no ai provider', 'no-ai-provider')
    }
    if (!model) {
      this.errorThrower.throw('no model')
    }
    if (!request.messages) {
      this.errorThrower.throw('Missing messages')
    }

    this.cancelByRequestId(taskId)
    this.tasks.set(taskId, { retryCount: 0 })

    const body = {
      ...(request.body ?? {}),
      messages: [...request.messages],
      model,
    } as CustomChatCompletionCreateParams

    if (body.stream || body.stream == null) {
      body.stream = true
      body.stream_options = { include_usage: true }
    }

    if (body.tools && body.tools.length > 0) {
      body.enable_thinking = false
    }

    // if enable_thinking is false, set thinking to disabled
    if (body.enable_thinking == false) {
      body.thinking = { type: 'disabled' }
    }
    
    if (body.thinking) {
      if (body.thinking.type === 'auto') {
        body.thinking = null
      } else {
        body.enable_thinking = body.thinking.type === 'enabled'
      }
    }

    if (body.response_format && body.model?.toLowerCase().startsWith('doubao')) {
      const responseFormat = body.response_format
      body.response_format = undefined
      body.text = { format: responseFormat }
    }

    const executeToolCall = callbacks?.executeToolCall
    const maxTrips = request.maxToolRoundTrips ?? 16

    try {
      const assistantTrace: ContentPart[] = []
      let aggregatedUsage: TokenUsage | undefined
      let lastRequestId: string | undefined
      let toolTripCount = 0
      let retriedEmptyAnswer = false
      let addedAnswerInstruction = false

      const finishWithContent = (
        content: string,
        reasoningContent: string | undefined,
        finishReason: string | undefined,
        toolCalls: LlmCompleteResult['tool_calls'],
        usage: TokenUsage | undefined,
      ) => {
        assistantTrace.push({
          type: 'assistant',
          content,
          ...(reasoningContent ? { reasoningContent } : {}),
          ...(toolCalls?.length ? { tool_calls: toolCalls } : {}),
          ...(finishReason != null ? { finishReason } : {}),
          ...(usage ? { usage } : {}),
        })
        return {
          success: true as const,
          content,
          reasoningContent,
          usage: aggregatedUsage ?? usage,
          finishReason,
          tool_calls: toolCalls,
          contents: assistantTrace,
          requestId: lastRequestId,
        }
      }

      while (true) {
        const answering = toolTripCount > 0
        if (answering) {
          body.tools = undefined
          body.tool_choice = undefined
          if (!addedAnswerInstruction) {
            body.messages.push({
              role: 'system',
              content: ANSWER_AFTER_SEARCH,
            })
            addedAnswerInstruction = true
          }
        } else if (Array.isArray(body.tools) && body.tools.length > 0) {
          const thinkingOn = body.enable_thinking === true || body.thinking?.type === 'enabled'
          body.tool_choice = thinkingOn ? 'auto' : 'required'
        } else {
          body.tool_choice = undefined
        }

        const streamReasoningPrefix = callbacks?.getExternalReasoningPrefix?.() ?? ''
        const onChunk =
          callbacks?.onChunk != null
            ? async (event: LlmChunkEvent) => {
              const blocked = isBlockedFinishReason(event.finishReason)
              const rawContent = event.content
              const content = blocked
                ? rawContent
                : answering && rawContent != null
                  ? visibleAnswerText(rawContent).length === 0
                    ? ''
                    : displayAnswerText(rawContent)
                  : rawContent
              await callbacks.onChunk?.({
                ...event,
                content,
                reasoningContent: blocked ? '' : streamReasoningPrefix + (event.reasoningContent ?? ''),
              })
            }
            : undefined

        const result = await this.makeRequest(platformId, body, request, taskId, onChunk)
        if (!result?.success) {
          return result
        }
        aggregatedUsage = this.mergeTokenUsage(aggregatedUsage, result.usage)
        lastRequestId = result.requestId ?? lastRequestId

        if (isBlockedFinishReason(result.finishReason)) {
          return finishWithContent(
            result.content ?? '',
            '',
            result.finishReason,
            undefined,
            result.usage,
          )
        }

        const tailReasoning = result.reasoningContent ?? ''
        const mergedRoundReasoning = streamReasoningPrefix + tailReasoning
        const hasToolCalls = (result.tool_calls?.length ?? 0) > 0
        if (answering) {
          const prose = visibleAnswerText(result.content ?? '')
          if (!prose && !retriedEmptyAnswer) {
            retriedEmptyAnswer = true
            continue
          }
          return finishWithContent(
            prose,
            mergedRoundReasoning || undefined,
            result.finishReason,
            undefined,
            result.usage,
          )
        }

        const wantsTools = result.finishReason === 'tool_calls' && hasToolCalls
        if (!wantsTools) {
          return finishWithContent(
            result.content ?? '',
            mergedRoundReasoning || undefined,
            result.finishReason,
            result.tool_calls,
            result.usage,
          )
        }

        if (!executeToolCall) {
          this.errorThrower.throw(
            'The model requested tool_calls, but executeToolCall is not configured.',
            'tool-call-not-handled',
          )
        }
        assistantTrace.push({
          type: 'assistant',
          content: result.content ?? '',
          ...(mergedRoundReasoning ? { reasoningContent: mergedRoundReasoning } : {}),
          ...(result.tool_calls?.length ? { tool_calls: result.tool_calls } : {}),
          ...(result.finishReason != null ? { finishReason: result.finishReason } : {}),
          ...(result.usage ? { usage: result.usage } : {}),
        })
        toolTripCount++
        if (toolTripCount > maxTrips) {
          this.errorThrower.throw(`Tool call round trips exceeded the limit (${maxTrips}).`, 'tool-round-limit')
        }

        body.messages.push({
          role: 'assistant',
          content: result.content || null,
          tool_calls: result.tool_calls,
        })

        for (const tc of result.tool_calls!) {
          const toolOutput = await executeToolCall(tc)
          body.messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: toolOutput,
          })
          assistantTrace.push({
            type: 'tool',
            tool_call_id: tc.id,
            content: toolOutput,
            name: tc.function?.name,
          })
        }
      }
    } finally {
      this.tasks.delete(taskId)
    }
  }

  cancel = async (taskId: string) => {
    this.cancelByRequestId(taskId)
  }

  cancelAll = async () => {
    for (const [, task] of this.tasks) {
      task?.completion?.controller?.abort?.()
    }
    this.tasks.clear()
  }

  private cancelByRequestId = (requestId: string) => {
    if (!requestId) {
      return
    }
    const task = this.tasks.get(requestId)
    task?.completion?.controller?.abort?.()
    this.tasks.delete(requestId)
  }

  private getInstance = async (platformId: string) => {
    const settings = await this.modelProvider.getSettings()
    const setting = settings.find((x) => x.id === platformId)

    let openai = this.instances.get(platformId)
    if (!openai) {
      openai = new OpenAI({
        apiKey: setting?.apiKey ?? 'keepcape',
        baseURL: setting?.baseUrl,
        dangerouslyAllowBrowser: true,
      })
      this.instances.set(platformId, openai)
    }

    openai.maxRetries = 3

    const isOfficial = !setting || setting.isOfficial || platformId === DefaultOfficialPlatformId
    if (isOfficial) {
      openai.apiKey = (await this.deps.account.getUser())?.accessToken ?? ''
      openai.baseURL = combineUrlSegments(this.deps.apiClient.apiSettings.endPoint, OFFICIAL_BASE_URL)
    }
    return { openai, isOfficial }
  }

  private makeRequest = async (
    platformId: string,
    body: CustomChatCompletionCreateParams,
    request: LlmCompleteRequest,
    taskId: string,
    onChunk?: (event: LlmChunkEvent) => Promise<void>,
  ): Promise<LlmCompleteResult> => {
    const { openai, isOfficial } = await this.getInstance(platformId)
    const apiSettings = this.deps.apiClient.apiSettings
    const headers = {
      x_public_appId: apiSettings.appId ?? '0',
      x_public_appVersion: apiSettings.appVersion ?? '1.0.0',
      platformId,
      camelcase: 'true',
      purpose: resolveOfficialPurpose(request.purpose, body.messages),
      language: request.responseLanguage ?? '',
      quality: request.quality ?? '',
    }
    const requestExtra: { headers: typeof headers; signal?: AbortSignal } = { headers }
    if (request.signal) {
      requestExtra.signal = request.signal
    }
    if (isOfficial) {
      const accessToken = (await this.deps.account.getUser())?.accessToken ?? ''
      if (isNullOrWhiteSpace(accessToken)) {
        this.throwLoginRequired(request, this.loginRequiredPayload('officialAi'))
      }
    }
    let completion: Awaited<ReturnType<typeof openai.chat.completions.create>>
    try {
      completion = await openai.chat.completions.create(body, requestExtra)
    } catch (error) {
      await this.throwIfOfficialRequestFailed(error, request, isOfficial)
    }
    const existRequest = this.tasks.has(taskId)
    if (!existRequest) {
      ; (completion as { controller?: { abort?: () => void } })?.controller?.abort?.()
      throw new Error('You have cancelled the task.')
    }
    const existTask = this.tasks.get(taskId)
    if (existTask) {
      existTask.completion = completion as TaskState['completion']
    }
    let result: LlmCompleteResult
    try {
      result = await this.parseCompletion(taskId, completion, onChunk)
    } catch (error) {
      if (error instanceof Error && error.message === 'You have cancelled the task.') {
        throw error
      }
      await this.throwIfOfficialRequestFailed(error, request, isOfficial)
    }
    if (isBlockedFinishReason(result?.finishReason)) {
      if (platformId === DefaultOfficialPlatformId) {
        await this.deps.aiQuota.updateAvailableAITokenCount()
      }
      return result
    }
    if (!result?.success || !result?.usage?.prompt_tokens) {
      if (
        (completion as { controller?: { signal?: { aborted?: boolean } } })?.controller?.signal?.aborted
      ) {
        throw new Error('You have cancelled the task.')
      }
      const task = this.tasks.get(taskId)
      if (task && (task.retryCount ?? 0) < 1) {
        task.retryCount = (task.retryCount ?? 0) + 1
        this.tasks.set(taskId, task)
        return await this.makeRequest(platformId, body, request, taskId, onChunk)
      }
      throw new Error('Unknown error,please retry.')
    }
    if (platformId === DefaultOfficialPlatformId) {
      await this.deps.aiQuota.updateAvailableAITokenCount()
    }
    return result
  }

  private throwIfOfficialRequestFailed = async (
    error: unknown,
    request: LlmCompleteRequest,
    isOfficial: boolean,
  ): Promise<never> => {
    const payload = extractErrorPayload(error)
    if (isNotLoginResponse(payload) || isNotLoginResponse(error)) {
      const loginError =
        payload !== null && typeof payload === 'object' && !Array.isArray(payload)
          ? { ...payload, reason: 'officialAi' as const }
          : {
              ...this.loginRequiredPayload('officialAi'),
              description:
                typeof payload === 'string' ? payload : this.loginRequiredPayload().description,
            }
      this.throwLoginRequired(request, loginError)
    }
    if (isOfficial && (isOutOfAvailableAITokenResponse(payload) || isOutOfAvailableAITokenResponse(error))) {
      await this.deps.aiQuota.markExhausted?.()
      const intensity = request.quotaNotice ?? 'dialog'
      if (intensity !== 'none') {
        notifyOfficialQuotaExhausted(this.events, { intensity, isLoggedIn: this.deps.isLoggedIn })
      }
      this.errorThrower.throw(JSON.stringify(this.quotaExhaustedPayload()), 'no-ai-token')
    }
    throw error
  }

  private throwLoginRequired = (request: LlmCompleteRequest, payload: unknown): never => {
    if (request.loginNotice === 'none') {
      throw new CustomError(this.getLoginRequiredDescription(), String(LOGIN_REQUIRED_CODE))
    }
    this.errorThrower.throw(JSON.stringify(payload))
  }

  private mergeTokenUsage = (
    a: TokenUsage | null | undefined,
    b: TokenUsage | null | undefined,
  ): TokenUsage | undefined => {
    if (!a && !b) {
      return undefined
    }
    if (!a) {
      return b ? { ...b, prompt_tokens_details: b.prompt_tokens_details ? { ...b.prompt_tokens_details } : undefined } : undefined
    }
    if (!b) {
      return { ...a, prompt_tokens_details: a.prompt_tokens_details ? { ...a.prompt_tokens_details } : undefined }
    }
    const out: TokenUsage = {
      prompt_tokens: (a.prompt_tokens ?? 0) + (b.prompt_tokens ?? 0),
      completion_tokens: (a.completion_tokens ?? 0) + (b.completion_tokens ?? 0),
      total_tokens: (a.total_tokens ?? 0) + (b.total_tokens ?? 0),
    }
    if (a.prompt_tokens_details || b.prompt_tokens_details) {
      const details: PromptTokensDetails = {
        cached_tokens:
          (a.prompt_tokens_details?.cached_tokens ?? 0) + (b.prompt_tokens_details?.cached_tokens ?? 0),
      }
      out.prompt_tokens_details = details
    }
    return out
  }

  private normalizeToolCallsFromApi = (raw: unknown): LlmToolCall[] | undefined => {
    if (!Array.isArray(raw) || raw.length === 0) {
      return undefined
    }
    const out: LlmToolCall[] = []
    for (const item of raw) {
      if (!item || typeof item !== 'object') {
        continue
      }
      const o = item as Record<string, unknown>
      const id = typeof o.id === 'string' ? o.id : ''
      if (!id) {
        continue
      }
      const fn = o.function as Record<string, unknown> | undefined
      const name = typeof fn?.name === 'string' ? fn.name : ''
      let argStr = ''
      if (typeof fn?.arguments === 'string') {
        argStr = fn.arguments
      } else if (fn?.arguments != null) {
        argStr = JSON.stringify(fn.arguments)
      }
      out.push({ id, type: 'function', function: { name, arguments: argStr } })
    }
    return out.length ? out : undefined
  }

  private mergeStreamToolCallDeltas = (byIndex: Map<number, StreamToolCallSlot>, deltas: unknown[]) => {
    if (!Array.isArray(deltas)) {
      return
    }
    for (const raw of deltas) {
      if (!raw || typeof raw !== 'object') {
        continue
      }
      const d = raw as Record<string, unknown>
      const idx = typeof d.index === 'number' ? d.index : 0
      let slot = byIndex.get(idx)
      if (!slot) {
        slot = { function: { name: '', arguments: '' } }
        byIndex.set(idx, slot)
      }
      if (typeof d.id === 'string' && d.id) {
        slot.id = d.id
      }
      const fn = d.function as Record<string, unknown> | undefined
      if (fn) {
        if (typeof fn.name === 'string' && fn.name) {
          slot.function.name += fn.name
        }
        if (typeof fn.arguments === 'string') {
          slot.function.arguments += fn.arguments
        }
      }
    }
  }

  private streamToolCallAccToLlmCalls = (
    byIndex: Map<number, StreamToolCallSlot>,
  ): LlmToolCall[] | undefined => {
    if (byIndex.size === 0) {
      return undefined
    }
    const keys = [...byIndex.keys()].sort((a, b) => a - b)
    const out: LlmToolCall[] = keys.map((k, i) => {
      const s = byIndex.get(k)!
      return {
        id: s.id || `stream_call_${k}_${i}`,
        type: 'function' as const,
        function: { name: s.function.name, arguments: s.function.arguments },
      }
    })
    return out.length ? out : undefined
  }

  private parseCompletion = async (
    taskId: string,
    completion: unknown,
    onChunk?: (event: LlmChunkEvent) => Promise<void>,
  ): Promise<LlmCompleteResult> => {
    const record = completion as {
      usage?: unknown
      choices?: Array<Record<string, unknown>>
      error?: { message?: string }
      id?: string
      controller?: { signal?: { aborted?: boolean } }
    } & AsyncIterable<Record<string, unknown>>

    if (record.usage || record?.choices) {
      const finishReason = record?.choices?.[0]?.finish_reason as string | undefined
      if (finishReason === 'lhx_custom_error') {
        this.errorThrower.throw(readChoiceText(record.choices?.[0]) ?? 'Unknown error')
      } else if (record.error) {
        this.errorThrower.throw(record.error.message ?? 'Unknown error')
      }
      const tokenUsage = this.parseCompletionTokenUsage(record)
      const msg = record.choices?.[0]?.message as Record<string, unknown> | undefined
      const contentRaw = msg?.content
      let content =
        typeof contentRaw === 'string' ? contentRaw : contentRaw == null ? '' : JSON.stringify(contentRaw)
      const reasoningRaw = msg?.reasoning_content ?? msg?.reasoning
      let reasoningContent = typeof reasoningRaw === 'string' ? reasoningRaw : undefined
      let tool_calls = this.normalizeToolCallsFromApi(msg?.tool_calls)
      const blocked = isBlockedFinishReason(finishReason)
      if (blocked) {
        content = content.trim() || blockedContentMessage(this.deps.locale)
        reasoningContent = ''
        tool_calls = undefined
      }
      if (onChunk) {
        await onChunk({
          chunk: completion,
          content,
          reasoningContent,
          taskId,
          done: true,
          finishReason,
          tool_calls,
        })
      }
      return {
        success: true,
        content,
        reasoningContent,
        usage: tokenUsage ?? undefined,
        requestId: record.id,
        finishReason,
        tool_calls,
      }
    }

    let content = ''
    let reasoningContent = ''
    let tokenUsage: TokenUsage | null = null
    let requestId = ''
    let finishReason: string | undefined
    let blocked = false
    let blockedReason = ''
    const toolCallAcc = new Map<number, StreamToolCallSlot>()
    for await (const chunk of record) {
      const ch0 = (chunk.choices as Array<Record<string, unknown>> | undefined)?.[0]
      const chunkFinish = ch0?.finish_reason as string | undefined
      if (chunkFinish === 'lhx_custom_error') {
        this.errorThrower.throw(readChoiceText(ch0) ?? 'Unknown error')
      } else if ((chunk as { error?: { message?: string } }).error) {
        this.errorThrower.throw((chunk as { error?: { message?: string } }).error?.message ?? 'Unknown error')
      }
      if (Array.isArray(chunk.choices) && chunk.choices.length > 0) {
        if (isBlockedFinishReason(chunkFinish)) {
          blocked = true
          finishReason = String(chunkFinish)
          const reasonText = readChoiceText(ch0)?.trim()
          if (reasonText) {
            blockedReason = reasonText
          }
          content = blockedReason || blockedContentMessage(this.deps.locale)
          reasoningContent = ''
          toolCallAcc.clear()
        } else if (!blocked) {
          if (ch0?.finish_reason) {
            finishReason = String(ch0.finish_reason)
          }
          const delta = ch0?.delta as
            | { content?: string; reasoning_content?: string; reasoning?: string; tool_calls?: unknown[] }
            | undefined
          if (delta) {
            content += delta.content ?? ''
            reasoningContent += delta.reasoning_content ?? delta.reasoning ?? ''
            if (delta.tool_calls) {
              this.mergeStreamToolCallDeltas(toolCallAcc, delta.tool_calls)
            }
          }
        }
        if (onChunk) {
          await onChunk({
            chunk: completion,
            content,
            reasoningContent,
            taskId,
            ...(blocked ? { finishReason } : {}),
          })
        }
      }
      const usage = chunk.usage as { prompt_tokens?: number } | undefined
      if (usage && usage.prompt_tokens) {
        tokenUsage = this.parseCompletionTokenUsage(chunk)
        requestId = typeof chunk.id === 'string' ? chunk.id : requestId
      }
    }
    const tool_calls = blocked ? undefined : this.streamToolCallAccToLlmCalls(toolCallAcc)
    if (blocked) {
      content = blockedReason || blockedContentMessage(this.deps.locale)
      reasoningContent = ''
    }
    if (onChunk) {
      await onChunk({
        chunk: completion,
        content,
        reasoningContent,
        taskId,
        done: true,
        finishReason,
        tool_calls,
      })
    }
    if (record?.controller?.signal?.aborted && !tokenUsage) {
      throw new Error('You have cancelled the task.')
    }
    return {
      success: true,
      content,
      reasoningContent: blocked ? '' : reasoningContent || undefined,
      usage: tokenUsage ?? undefined,
      requestId,
      finishReason,
      tool_calls,
    }
  }

  private parseCompletionTokenUsage = (completion: unknown): TokenUsage | null => {
    const usage = (completion as { usage?: Record<string, unknown> })?.usage
    if (usage && usage.prompt_tokens) {
      const details = usage.prompt_tokens_details as { cached_tokens?: unknown } | undefined
      return {
        prompt_tokens: toInt(usage.prompt_tokens),
        completion_tokens: toInt(usage.completion_tokens),
        total_tokens: toInt(usage.total_tokens),
        prompt_tokens_details: {
          cached_tokens: toInt(details?.cached_tokens),
        },
      }
    }
    return null
  }
}
