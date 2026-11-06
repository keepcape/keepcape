/** Base URL for Microsoft Edge TTS service endpoints */
export const BASE_URL = "speech.platform.bing.com/consumer/speech/synthesize/readaloud";

/** Trusted client token used for authentication with the TTS service */
export const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";

/** WebSocket URL for TTS streaming synthesis on the legacy host */
export const WSS_URL = `wss://${BASE_URL}/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}`;

/** HTTP URL for fetching available voices list. The voice list stays on the legacy host. */
export const VOICE_LIST_URL = `https://${BASE_URL}/voices/list?trustedclienttoken=${TRUSTED_CLIENT_TOKEN}`;

export type SynthesisEndpoint = {
  host: string;
  url: string;
  /** 新主机要求把 TrustedClientToken 再作为 Ocp-Apim-Subscription-Key 传一次。 */
  subscriptionKey: boolean;
};

/**
 * 合成端点，按尝试顺序排列。
 * 旧主机配 v2 令牌可以握手。新主机常返回 200 而不升级 WebSocket，只作回退。
 */
export const SYNTHESIS_ENDPOINTS: readonly SynthesisEndpoint[] = [
  {
    host: "speech.platform.bing.com",
    url: `wss://${BASE_URL}/edge/v1`,
    subscriptionKey: false,
  },
  {
    host: "api.msedgeservices.com",
    url: "wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1",
    subscriptionKey: true,
  },
];

/** Default voice to use when none is specified */
export const DEFAULT_VOICE = "en-US-AvaMultilingualNeural";

/** Version string for Chromium browser emulation */
export const CHROMIUM_FULL_VERSION = "155.0.4283.45";

/** Major version number extracted from the full Chromium version */
export const CHROMIUM_MAJOR_VERSION = CHROMIUM_FULL_VERSION.split(".")[0];

/** Security token version for API authentication. The `2-` prefix selects the v2 token format. */
export const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;

export const buildSynthesisUrl = (endpoint: SynthesisEndpoint, secMsGec: string, connectionId: string): string => {
  const url = new URL(endpoint.url);
  url.searchParams.set("TrustedClientToken", TRUSTED_CLIENT_TOKEN);
  url.searchParams.set("Sec-MS-GEC", secMsGec);
  url.searchParams.set("Sec-MS-GEC-Version", SEC_MS_GEC_VERSION);
  url.searchParams.set("ConnectionId", connectionId);
  if (endpoint.subscriptionKey) {
    url.searchParams.set("Ocp-Apim-Subscription-Key", TRUSTED_CLIENT_TOKEN);
  }
  return url.toString();
};

/** Base HTTP headers for API requests, mimicking a real browser */
export const BASE_HEADERS = {
  "User-Agent": `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR_VERSION}.0.0.0`,
  "Accept-Encoding": "gzip, deflate, br, zstd",
  "Accept-Language": "en-US,en;q=0.9",
};

/** HTTP headers specific to WebSocket connection requests */
export const WSS_HEADERS = {
  ...BASE_HEADERS,
  "Pragma": "no-cache",
  "Cache-Control": "no-cache",
  "Origin": "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
  "Sec-WebSocket-Version": "13",
};

/** HTTP headers specific to voice list API requests */
export const VOICE_HEADERS = {
  ...BASE_HEADERS,
  "Authority": "speech.platform.bing.com",
  "Sec-CH-UA": `" Not;A Brand";v="99", "Microsoft Edge";v="${CHROMIUM_MAJOR_VERSION}", "Chromium";v="${CHROMIUM_MAJOR_VERSION}"`,
  "Sec-CH-UA-Mobile": "?0",
  "Accept": "*/*",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-Mode": "cors",
  "Sec-Fetch-Dest": "empty",
}; 

export const outputFormat = "webm-24khz-16bit-mono-opus";
// private readonly outputFormat = "audio-24khz-48kbitrate-mono-mp3"
/** 与 outputFormat webm-24khz-16bit-mono-opus 一致*/
export const STREAM_WEBM_MIME = 'audio/webm; codecs="opus"';