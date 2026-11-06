import {
  browserConnectId,
  browserEscape,
  browserUnescape,
  browserSsmlHeadersPlusData,
  browserDateToString,
  browserMkssml,
  browserRemoveIncompatibleCharacters,
} from './browser-utils';
import {
  NoAudioReceived,
  UnexpectedResponse,
  UnknownResponse,
  WebSocketError
} from "./exceptions";
import { TTSConfig } from './tts_config';
import { DEFAULT_VOICE, SYNTHESIS_ENDPOINTS, buildSynthesisUrl, outputFormat, type SynthesisEndpoint } from './constants';
import { BrowserDRM } from './browser-drm';

// Browser-specific types (avoiding Node.js Buffer dependency)
export interface BrowserTTSChunk {
  type: "audio" | "WordBoundary" | "SentenceBoundary";
  data?: Uint8Array;
  duration?: number;
  offset?: number;
  text?: string;
}

export interface BrowserCommunicateState {
  partialText: Uint8Array;
  offsetCompensation: number;
  lastDurationOffset: number;
  streamWasCalled: boolean;
};

// Browser-compatible Buffer utilities
class BrowserBuffer {
  static from(input: string | ArrayBuffer | Uint8Array, encoding?: string): Uint8Array {
    if (typeof input === 'string') {
      return new TextEncoder().encode(input);
    } else if (input instanceof ArrayBuffer) {
      return new Uint8Array(input);
    } else if (input instanceof Uint8Array) {
      return input;
    }
    throw new Error('Unsupported input type for BrowserBuffer.from');
  }

  static concat(arrays: Uint8Array[]): Uint8Array {
    const totalLength = arrays.reduce((sum, arr) => sum + arr.length, 0);
    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const arr of arrays) {
      result.set(arr, offset);
      offset += arr.length;
    }
    return result;
  }
}

// Browser-compatible versions of utility functions
function browserGetHeadersAndDataFromText(message: Uint8Array): [{ [key: string]: string }, Uint8Array] {
  const messageString = new TextDecoder().decode(message);
  const headerEndIndex = messageString.indexOf('\r\n\r\n');

  const headers: { [key: string]: string } = {};
  if (headerEndIndex !== -1) {
    const headerString = messageString.substring(0, headerEndIndex);
    const headerLines = headerString.split('\r\n');
    for (const line of headerLines) {
      const [key, value] = line.split(':', 2);
      if (key && value) {
        headers[key] = value.trim();
      }
    }
  }

  const headerByteLength = new TextEncoder().encode(messageString.substring(0, headerEndIndex + 4)).length;
  return [headers, message.slice(headerByteLength)];
}

function browserGetHeadersAndDataFromBinary(message: Uint8Array): [{ [key: string]: string }, Uint8Array] {
  if (message.length < 2) {
    throw new Error('Message too short to contain header length');
  }

  const headerLength = (message[0] << 8) | message[1]; // Read big-endian uint16
  const headers: { [key: string]: string } = {};

  if (headerLength > 0 && headerLength + 2 <= message.length) {
    const headerBytes = message.slice(2, headerLength + 2);
    const headerString = new TextDecoder().decode(headerBytes);
    const headerLines = headerString.split('\r\n');
    for (const line of headerLines) {
      const [key, value] = line.split(':', 2);
      if (key && value) {
        headers[key] = value.trim();
      }
    }
  }

  return [headers, message.slice(headerLength + 2)];
}

function browserSplitTextByByteLength(text: string, byteLength: number): Generator<Uint8Array> {
  return (function* () {
    let buffer = new TextEncoder().encode(text);

    if (byteLength <= 0) {
      throw new Error("byteLength must be greater than 0");
    }

    while (buffer.length > byteLength) {
      let splitAt = byteLength;

      // Try to find a good split point (space or newline)
      const slice = buffer.slice(0, byteLength);
      const sliceText = new TextDecoder().decode(slice);
      const lastNewline = sliceText.lastIndexOf('\n');
      const lastSpace = sliceText.lastIndexOf(' ');

      if (lastNewline > 0) {
        splitAt = new TextEncoder().encode(sliceText.substring(0, lastNewline)).length;
      } else if (lastSpace > 0) {
        splitAt = new TextEncoder().encode(sliceText.substring(0, lastSpace)).length;
      }

      const chunk = buffer.slice(0, splitAt);
      const chunkText = new TextDecoder().decode(chunk).trim();
      if (chunkText) {
        yield new TextEncoder().encode(chunkText);
      }

      buffer = buffer.slice(splitAt);
    }

    const remainingText = new TextDecoder().decode(buffer).trim();
    if (remainingText) {
      yield new TextEncoder().encode(remainingText);
    }
  })();
}

/**
 * Configuration options for the browser Communicate class.
 */
export interface BrowserCommunicateOptions {
  /** Voice to use for synthesis (e.g., "en-US-EmmaMultilingualNeural") */
  voice?: string;
  /** Speech rate adjustment (e.g., "+20%", "-10%") */
  rate?: string;
  /** Volume level adjustment (e.g., "+50%", "-25%") */
  volume?: string;
  /** Pitch adjustment in Hz (e.g., "+5Hz", "-10Hz") */
  pitch?: string;
  /** WebSocket connection timeout in milliseconds */
  connectionTimeout?: number;
  /** When aborted, the WebSocket is closed and stream ends with AbortError */
  signal?: AbortSignal;
}

/**
 * Browser-specific Communicate class that uses only browser-native APIs.
 * Uses native WebSocket and Web Crypto API, avoiding any Node.js dependencies.
 * 
 * @example
 * ```typescript
 * const communicate = new BrowserCommunicate('Hello, world!', {
 *   voice: 'en-US-EmmaMultilingualNeural',
 * });
 * 
 * for await (const chunk of communicate.stream()) {
 *   if (chunk.type === 'audio' && chunk.data) {
 *     // Handle audio data
 *   }
 * }
 * ```
 */
export class BrowserCommunicate {
  private readonly ttsConfig: TTSConfig;
  private readonly texts: Generator<Uint8Array>;
  private readonly connectionTimeout?: number;
  private readonly abortSignal?: AbortSignal;

  private state: BrowserCommunicateState = {
    partialText: BrowserBuffer.from(''),
    offsetCompensation: 0,
    lastDurationOffset: 0,
    streamWasCalled: false,
  };

  /**
   * Creates a new browser Communicate instance for text-to-speech synthesis.
   * 
   * @param text - The text to synthesize
   * @param options - Configuration options for synthesis
   */
  constructor(text: string, options: BrowserCommunicateOptions = {}) {
    this.ttsConfig = new TTSConfig({
      voice: options.voice || DEFAULT_VOICE,
      rate: options.rate,
      volume: options.volume,
      pitch: options.pitch,
    });

    if (typeof text !== 'string') {
      throw new TypeError('text must be a string');
    }

    this.texts = browserSplitTextByByteLength(
      browserEscape(browserRemoveIncompatibleCharacters(text)),
      // browserCalcMaxMesgSize(this.ttsConfig.voice, this.ttsConfig.rate, this.ttsConfig.volume, this.ttsConfig.pitch),
      4096,
    );

    this.connectionTimeout = options.connectionTimeout ?? 12_000;
    this.abortSignal = options.signal;
  }

  private parseMetadata(data: Uint8Array): BrowserTTSChunk {
    const metadata = JSON.parse(new TextDecoder().decode(data));
    for (const metaObj of metadata['Metadata']) {
      const metaType = metaObj['Type'];
      if (metaType === 'WordBoundary' || metaType === 'SentenceBoundary') {
        const currentOffset = metaObj['Data']['Offset'] + this.state.offsetCompensation;
        const currentDuration = metaObj['Data']['Duration'];
        return {
          type: metaType,
          offset: currentOffset,
          duration: currentDuration,
          text: browserUnescape(metaObj['Data']['text']['Text']),
        };
      }
      if (metaType === 'SessionEnd') {
        continue;
      }
      throw new UnknownResponse(`Unknown metadata type: ${metaType}`);
    }
    throw new UnexpectedResponse('No WordBoundary metadata found');
  }

  /**
   * 按端点顺序握手。onerror/onclose 发生在 onopen 之前才试下一个主机。
   * 取消信号中断第一次握手时不再回退。
   */
  private async openSynthesisSocket(): Promise<WebSocket> {
    const abortError = () => new DOMException('Aborted', 'AbortError');
    let lastRefused: HandshakeRefused | undefined;
    for (let index = 0; index < SYNTHESIS_ENDPOINTS.length; index++) {
      const endpoint = SYNTHESIS_ENDPOINTS[index];
      if (this.abortSignal?.aborted) {
        throw abortError();
      }
      try {
        return await this.connectEndpoint(endpoint);
      } catch (error) {
        if (this.abortSignal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
          throw error instanceof DOMException && error.name === 'AbortError' ? error : abortError();
        }
        if (error instanceof HandshakeRefused) {
          lastRefused = error;
          if (index + 1 < SYNTHESIS_ENDPOINTS.length) {
            console.warn(`[EdgeTTS] handshake refused by ${endpoint.host}, falling back`);
          }
          continue;
        }
        throw error;
      }
    }
    throw lastRefused ?? new WebSocketError('WebSocket connection to Edge TTS failed');
  }

  private async connectEndpoint(endpoint: SynthesisEndpoint): Promise<WebSocket> {
    if (this.abortSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const secMsGec = await BrowserDRM.generateSecMsGec();
    if (this.abortSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const url = buildSynthesisUrl(endpoint, secMsGec, browserConnectId());
    let websocket: WebSocket;
    try {
      websocket = new WebSocket(url);
    } catch (error) {
      throw new HandshakeRefused(error instanceof Error ? error.message : 'Failed to create WebSocket');
    }

    return new Promise<WebSocket>((resolve, reject) => {
      let settled = false;
      let timeoutId: number | undefined;
      const abortError = () => new DOMException('Aborted', 'AbortError');
      const cleanup = () => {
        this.abortSignal?.removeEventListener('abort', onAbort);
        if (timeoutId !== undefined) {
          window.clearTimeout(timeoutId);
          timeoutId = undefined;
        }
      };
      const settle = (fn: () => void) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        fn();
      };
      const fail = (error: Error) => {
        settle(() => {
          try {
            if (websocket.readyState === WebSocket.CONNECTING || websocket.readyState === WebSocket.OPEN) {
              websocket.close();
            }
          } catch {
            /* noop */
          }
          reject(error);
        });
      };
      const onAbort = () => {
        fail(abortError());
      };
      if (this.abortSignal) {
        if (this.abortSignal.aborted) {
          fail(abortError());
          return;
        }
        this.abortSignal.addEventListener('abort', onAbort);
      }
      if (this.connectionTimeout) {
        timeoutId = window.setTimeout(() => {
          fail(new HandshakeRefused('Connection timeout'));
        }, this.connectionTimeout);
      }
      websocket.onopen = () => {
        websocket.onerror = null;
        websocket.onclose = null;
        settle(() => resolve(websocket));
      };
      websocket.onerror = () => {
        fail(new HandshakeRefused('WebSocket handshake refused'));
      };
      websocket.onclose = () => {
        fail(new HandshakeRefused('WebSocket handshake refused'));
      };
    });
  }

  private async * _stream(): AsyncGenerator<BrowserTTSChunk, void, unknown> {
    const websocket = await this.openSynthesisSocket();
    const messageQueue: (BrowserTTSChunk | Error | 'close')[] = [];
    let resolveMessage: (() => void) | null = null;

    let rejectConnect: ((reason: Error) => void) | undefined;
    const abortError = () => new DOMException('Aborted', 'AbortError');
    const rejectConnection = (error: Error) => {
      const reject = rejectConnect;
      rejectConnect = undefined;
      reject?.(error);
    };
    const closeWebSocket = () => {
      try {
        if (websocket.readyState === WebSocket.OPEN || websocket.readyState === WebSocket.CONNECTING) {
          websocket.close();
        }
      } catch {
        /* noop */
      }
    };
    const onAbort = () => {
      closeWebSocket();
      rejectConnection(abortError());
    };

    if (this.abortSignal) {
      if (this.abortSignal.aborted) {
        closeWebSocket();
        throw abortError();
      }
      this.abortSignal.addEventListener('abort', onAbort);
    }

    try {
      // Set connection timeout if specified
      let timeoutId: number | undefined;
      if (this.connectionTimeout) {
        timeoutId = window.setTimeout(() => {
          websocket.close();
          messageQueue.push(new WebSocketError('Connection timeout'));
          if (resolveMessage) resolveMessage();
        }, this.connectionTimeout);
      }

      websocket.onmessage = (event: MessageEvent) => {
        // Clear timeout on first message
        if (timeoutId) {
          window.clearTimeout(timeoutId);
          timeoutId = undefined;
        }

        const data = event.data;

        if (typeof data === 'string') {
          // Text message
          const [headers, parsedData] = browserGetHeadersAndDataFromText(BrowserBuffer.from(data));

          const path = headers['Path'];
          if (path === 'audio.metadata') {
            try {
              const parsedMetadata = this.parseMetadata(parsedData);
              this.state.lastDurationOffset = parsedMetadata.offset! + parsedMetadata.duration!;
              messageQueue.push(parsedMetadata);
            } catch (e) {
              messageQueue.push(e as Error);
            }
          } else if (path === 'turn.end') {
            this.state.offsetCompensation = this.state.lastDurationOffset;
            // Add average padding typically added by the service to the end of the audio
            this.state.offsetCompensation += 8_750_000;
            websocket.close();
          } else if (path !== 'response' && path !== 'turn.start') {
            messageQueue.push(new UnknownResponse(`Unknown path received: ${path}`));
          }
        } else if (data instanceof ArrayBuffer) {
          // Binary message
          const bufferData = BrowserBuffer.from(data);
          if (bufferData.length < 2) {
            messageQueue.push(new UnexpectedResponse('We received a binary message, but it is missing the header length.'));
          } else {
            const [headers, audioData] = browserGetHeadersAndDataFromBinary(bufferData);

            if (headers['Path'] !== 'audio') {
              messageQueue.push(new UnexpectedResponse('Received binary message, but the path is not audio.'));
            } else {
              const contentType = headers['Content-Type'];
              if (contentType !== 'audio/mpeg' && !contentType?.startsWith('audio/webm')) {
                if (audioData.length > 0) {
                  messageQueue.push(new UnexpectedResponse('Received binary message, but with an unexpected Content-Type.'));
                }
              } else if (audioData.length === 0) {
                messageQueue.push(new UnexpectedResponse('Received binary message, but it is missing the audio data.'));
              } else {
                messageQueue.push({ type: 'audio', data: audioData });
              }
            }
          }
        } else if (data instanceof Blob) {
          // Handle Blob data (convert to ArrayBuffer first)
          data.arrayBuffer().then(arrayBuffer => {
            const bufferData = BrowserBuffer.from(arrayBuffer);
            if (bufferData.length < 2) {
              messageQueue.push(new UnexpectedResponse('We received a binary message, but it is missing the header length.'));
            } else {
              const [headers, audioData] = browserGetHeadersAndDataFromBinary(bufferData);

              if (headers['Path'] !== 'audio') {
                messageQueue.push(new UnexpectedResponse('Received binary message, but the path is not audio.'));
              } else {
                const contentType = headers['Content-Type'];
                if (contentType !== 'audio/mpeg' && !contentType?.startsWith('audio/webm')) {
                  if (audioData.length > 0) {
                    messageQueue.push(new UnexpectedResponse('Received binary message, but with an unexpected Content-Type.'));
                  }
                } else if (audioData.length === 0) {
                  messageQueue.push(new UnexpectedResponse('Received binary message, but it is missing the audio data.'));
                } else {
                  messageQueue.push({ type: 'audio', data: audioData });
                }
              }
            }
            if (resolveMessage) resolveMessage();
          });
        }

        if (resolveMessage) resolveMessage();
      };

      websocket.onerror = () => {
        if (timeoutId) {
          window.clearTimeout(timeoutId);
          timeoutId = undefined;
        }
        const error = new WebSocketError('WebSocket error occurred');
        messageQueue.push(error);
        if (resolveMessage) resolveMessage();
        rejectConnection(error);
      };

      websocket.onclose = () => {
        if (timeoutId) {
          window.clearTimeout(timeoutId);
          timeoutId = undefined;
        }
        messageQueue.push('close');
        if (resolveMessage) resolveMessage();
        rejectConnection(new WebSocketError('WebSocket connection closed'));
      };

      if (websocket.readyState !== WebSocket.OPEN) {
        throw new WebSocketError('WebSocket connection closed');
      }

      const sentenceBoundaryEnabled = this.state.partialText.length > 50;

      websocket.send(
        `X-Timestamp:${browserDateToString()}\r\n`
        + 'Content-Type:application/json; charset=utf-8\r\n'
        + 'Path:speech.config\r\n\r\n'
        + '{"context":{"synthesis":{"audio":{"metadataoptions":{'
        + '"sentenceBoundaryEnabled":"' + sentenceBoundaryEnabled + '","wordBoundaryEnabled":"true"},'
        + '"outputFormat":"' + outputFormat + '"'
        + '}}}}\r\n'
      );

      websocket.send(
        browserSsmlHeadersPlusData(
          browserConnectId(),
          browserDateToString(),
          browserMkssml(this.ttsConfig.voice, this.ttsConfig.rate, this.ttsConfig.volume, this.ttsConfig.pitch, new TextDecoder().decode(this.state.partialText)),
        )
      );

      let audioWasReceived = false;
      while (true) {
        if (messageQueue.length > 0) {
          const message = messageQueue.shift()!;
          if (message === 'close') {
            if (this.abortSignal?.aborted) {
              throw abortError();
            }
            if (!audioWasReceived) {
              throw new NoAudioReceived('No audio was received.');
            }
            break;
          } else if (message instanceof Error) {
            throw message;
          } else {
            if (message.type === 'audio') audioWasReceived = true;
            yield message;
          }
        } else {
          // Use a more responsive wait mechanism
          await new Promise<void>(resolve => {
            resolveMessage = resolve;
            // Add a small timeout to prevent indefinite waiting
            setTimeout(resolve, 50);
          });
        }
      }
    } finally {
      this.abortSignal?.removeEventListener('abort', onAbort);
      rejectConnect = undefined;
    }
  }

  /**
   * Streams text-to-speech synthesis results using native browser WebSocket.
   * Uses only browser-native APIs, avoiding Node.js dependencies.
   * 
   * @yields BrowserTTSChunk - Audio data or word boundary information
   * @throws {Error} If called more than once
   * @throws {NoAudioReceived} If no audio data is received
   * @throws {WebSocketError} If WebSocket connection fails
   */
  async * stream(): AsyncGenerator<BrowserTTSChunk, void, unknown> {
    if (this.state.streamWasCalled) {
      throw new Error('stream can only be called once.');
    }
    this.state.streamWasCalled = true;

    for (const partialText of this.texts) {
      this.state.partialText = partialText;
      for await (const message of this._stream()) {
        yield message;
      }
    }
  }
}

/** 握手在 onopen 之前失败。只用于决定要不要换主机，最终仍作为 WebSocketError 抛出。 */
class HandshakeRefused extends WebSocketError {
  constructor(message = 'WebSocket handshake refused') {
    super(message);
    this.name = 'HandshakeRefused';
  }
} 