import { TRUSTED_CLIENT_TOKEN } from './constants';
import { SkewAdjustmentError } from "./exceptions";

const WIN_EPOCH = 11644473600;
const S_TO_NS = 1e9;

const SHA256_INITIAL = [
  0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
  0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
];

const SHA256_STATE = [
  0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A,
  0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2,
];

const SHA256_SCHEDULE = [
  0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA,
  0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
  0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33,
  0xD258B060, 0x72766564,
];

const SHA256_ROUND_CONSTANTS = [
  0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5,
  0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
  0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3,
  0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
  0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC,
  0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
  0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7,
  0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
  0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13,
  0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
  0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3,
  0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
  0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5,
  0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
  0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208,
  0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
];

const SHA256_ADJUSTMENT = 0xC9DC06A7;
const SHA256_SIGMA0_ADJUSTMENT = 0x059C0B80;
const SHA256_SIGMA1_ADJUSTMENT = 0x000B92C0;
const SHA256_BLOCK_CONSTANTS = [
  ...SHA256_ROUND_CONSTANTS.slice(0, 14),
  SHA256_ADJUSTMENT,
  ...SHA256_ROUND_CONSTANTS.slice(15),
];

const CS64_COEFFICIENTS: ReadonlyArray<readonly [number, number]> = [
  [0xE82E91B1, 0xB32700D0],
  [0x44DE24C6, 0x88DFF51D],
  [0x3BEB65BC, 0x29514038],
  [0xC89C5933, 0xB328CBDF],
  [0x8D1EC211, 0xD405B4D5],
  [0x314EF5D5, 0x26E55F3C],
  [0xE92491B1, 0x607801C6],
  [0xF0A5B9D5, 0x82B2C1FB],
  [0x06064CF3, 0xFA51A3DA],
  [0xDA79FA60, 0x207CC464],
  [0xBED20560, 0x3C3C74F3],
  [0x89F9C9F8, 0xD2D14B61],
  [0x35FA38C6, 0xBB04A2C1],
  [0xCB49E3C6, 0xC5626167],
];

const CS64_FACTOR = 0x82893933;
const CS64_ADJUSTMENT0 = 0xF2F90B1A;
const CS64_ADJUSTMENT1 = 0x0B1A0000;

const u32 = (value: number) => value >>> 0;

const mul32 = (left: number, right: number) => Math.imul(left, right) >>> 0;

const rotr = (value: number, bits: number) =>
  ((value >>> bits) | (value << (32 - bits))) >>> 0;

const rol16 = (value: number) => ((value << 16) | (value >>> 16)) >>> 0;

const sigma0 = (value: number) =>
  (rotr(value, 7) ^ rotr(value, 18) ^ (value >>> 3)) >>> 0;

const sigma1 = (value: number) =>
  (rotr(value, 17) ^ rotr(value, 19) ^ (value >>> 10)) >>> 0;

const expandSha256Schedule = (words: number[], firstWord = 16) => {
  for (let index = firstWord; index < 64; index++) {
    const x = words[index - 2];
    const y = words[index - 15];
    words.push(u32(sigma1(x) + words[index - 7] + sigma0(y) + words[index - 16]));
  }
};

const sha256Rounds = (state: readonly number[], words: readonly number[], firstRound = 0) => {
  let a = state[0];
  let b = state[1];
  let c = state[2];
  let d = state[3];
  let e = state[4];
  let f = state[5];
  let g = state[6];
  let h = state[7];
  const constants = firstRound === 14 ? SHA256_BLOCK_CONSTANTS : SHA256_ROUND_CONSTANTS;
  for (let index = firstRound; index < 64; index++) {
    const sum1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
    const choose = (g ^ (e & (f ^ g))) >>> 0;
    const t1 = u32(h + sum1 + choose + constants[index] + words[index]);
    const sum0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
    const majority = ((a & b) | (c & (a | b))) >>> 0;
    const t2 = u32(sum0 + majority);
    h = g;
    g = f;
    f = e;
    e = u32(d + t1);
    d = c;
    c = b;
    b = a;
    a = u32(t1 + t2);
  }
  return [a, b, c, d, e, f, g, h];
};

const sha256Init = (data: Uint8Array) => {
  const words = new Array<number>(14).fill(0);
  words.push(((data[0] << 16) | (data[1] << 8) | data[2]) >>> 0);
  words.push(((data[3] << 24) | (data[4] << 16) | (data[5] << 8) | data[6]) >>> 0);
  for (let index = 16; index < 30; index++) {
    let value = SHA256_SCHEDULE[index - 16];
    if (index - 2 >= 14) {
      const mixed = sigma1(words[index - 2]);
      value += index === 16 ? u32(mixed ^ SHA256_SIGMA1_ADJUSTMENT) : mixed;
    }
    if (index - 7 >= 14) {
      value += words[index - 7];
    }
    if (index - 15 >= 14) {
      const mixed = sigma0(words[index - 15]);
      value += index === 29 ? u32(mixed ^ SHA256_SIGMA0_ADJUSTMENT) : mixed;
    }
    words.push(u32(value));
  }
  words.push(u32(
    sigma1(words[28])
    + words[23]
    + sigma0(words[15])
    + words[14]
    + SHA256_ADJUSTMENT
    - SHA256_ROUND_CONSTANTS[14],
  ));
  expandSha256Schedule(words, 31);
  const working = sha256Rounds(SHA256_STATE, words, 14);
  return SHA256_INITIAL.map((word, index) => u32(word + working[index]));
};

const sha256Digest = (data: Uint8Array) => {
  if (data.length < 7) {
    throw new Error('Token salt must contain at least seven bytes');
  }
  const length = 57 + data.length;
  const zeroCount = ((55 - length) % 64 + 64) % 64;
  const tail = data.subarray(7);
  const padded = new Uint8Array(tail.length + 1 + zeroCount + 8);
  padded.set(tail, 0);
  padded[tail.length] = 0x80;
  const bitLength = BigInt(length) * 8n;
  const view = new DataView(padded.buffer);
  const lengthOffset = padded.length - 8;
  view.setUint32(lengthOffset, Number(bitLength >> 32n), false);
  view.setUint32(lengthOffset + 4, Number(bitLength & 0xffffffffn), false);

  let state = sha256Init(data.subarray(0, 7));
  for (let offset = 0; offset < padded.length; offset += 64) {
    const words: number[] = [];
    for (let index = 0; index < 16; index++) {
      words.push(view.getUint32(offset + index * 4, false));
    }
    expandSha256Schedule(words);
    const working = sha256Rounds(state, words);
    state = state.map((word, index) => u32(word + working[index]));
  }

  const digest = new Uint8Array(32);
  const digestView = new DataView(digest.buffer);
  state.forEach((word, index) => digestView.setUint32(index * 4, word, false));
  return digest;
};

const wordsLe4Even = (data: Uint8Array) => {
  const pad = (4 - (data.length % 4)) % 4;
  const padded = new Uint8Array(data.length + pad);
  padded.set(data);
  const view = new DataView(padded.buffer);
  const words: number[] = [];
  for (let offset = 0; offset < padded.length; offset += 4) {
    words.push(view.getUint32(offset, true));
  }
  if (words.length % 2 === 1) {
    words.push(0);
  }
  return words;
};

const cs64Digest = (data: Uint8Array, digest: Uint8Array): [number, number] => {
  const digestView = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const keyA = u32(digestView.getUint32(0, true) | 1);
  const keyB = u32(digestView.getUint32(4, true) | 1);
  const factors = [mul32(keyA, CS64_FACTOR), mul32(keyB, CS64_FACTOR)];
  const terms = CS64_COEFFICIENTS.map(([coefficient], index) => mul32(coefficient, factors[index % 2]));
  const offsets = CS64_COEFFICIENTS.map(([, offset]) => offset);
  const prefixed = new Uint8Array(data.length + 1);
  prefixed.set(data, 1);
  wordsLe4Even(prefixed).forEach((word, index) => {
    let term = mul32(word, index % 2 === 0 ? keyA : keyB);
    let offset = mul32(rol16(word), index % 2 === 0 ? 0xEF0569FB : 0xC31713DB);
    if (index === 0) {
      term = u32(term + mul32(CS64_ADJUSTMENT0, factors[0]));
      offset = u32(offset + CS64_ADJUSTMENT1);
    }
    terms.push(term);
    offsets.push(offset);
  });

  let swapAcc = 0;
  let swapLast = 0;
  let state = 0;
  let acc = 0;
  for (let index = 0; index < terms.length; index += 2) {
    const x = terms[index];
    const y = terms[index + 1];
    let rotated = rol16(u32(offsets[index] + x));
    let mixed = mul32(rotated, 0x76F50F34);
    swapAcc += u32(mul32(rol16(mixed), 0xC3EFEA97) + mixed);
    rotated = rol16(u32(offsets[index + 1] + y));
    mixed = mul32(rotated, 0x1881CE3C);
    swapLast = u32(mul32(rol16(mixed), 0x35BD1EC9) + mixed);
    swapAcc = u32(swapAcc + swapLast);

    state = u32(mul32(state, keyA) + x);
    state = mul32(rol16(state), 0xCF98B111);
    state = mul32(rol16(state), 0x87085B9F);
    state = mul32(rol16(state), 0x12CEB96D);
    state = mul32(rol16(state), 0x257E1D83);
    acc += state;
    let folded = u32(mul32(state, keyB) + y);
    folded = mul32(rol16(folded), 0xA27416F5);
    folded = mul32(rol16(folded), 0xD38396FF);
    state = mul32(rol16(mul32(rol16(folded), 0x7C932B89)), 0xBFA49F69);
    acc = u32(acc + state);
  }
  return [u32(swapLast ^ state), u32(swapAcc ^ acc)];
};

const bytesToHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();

const tokenHash = (data: Uint8Array): [string, string] => {
  const digest = sha256Digest(data);
  const [low, high] = cs64Digest(data, digest);
  const packed = new Uint8Array(8);
  const view = new DataView(packed.buffer);
  view.setUint32(0, low, true);
  view.setUint32(4, high, true);
  return [bytesToHex(packed), bytesToHex(digest)];
};

/**
 * Sec-MS-GEC v2 token: `<16 hex CS64>-<64 hex SHA-256>`.
 * `unixTimestamp` overrides the clock for tests; production uses the skewed clock.
 */
export const generateSecMsGecV2 = (unixTimestamp?: number): string => {
  let ticks = unixTimestamp === undefined ? BrowserDRM.getUnixTimestamp() : unixTimestamp;
  ticks += WIN_EPOCH;
  ticks -= ticks % 300;
  ticks *= S_TO_NS / 100;
  const strToHash = `${ticks.toFixed(0)}${TRUSTED_CLIENT_TOKEN}`;
  const [cs64, sha256] = tokenHash(new TextEncoder().encode(strToHash));
  return `${cs64}-${sha256}`;
};

/**
 * Browser-specific DRM class that uses only Web APIs.
 * The v2 token digest is computed in-process; MUID still uses Web Crypto.
 */
export class BrowserDRM {
  private static clockSkewSeconds = 0.0;

  static adjClockSkewSeconds(skewSeconds: number) {
    BrowserDRM.clockSkewSeconds += skewSeconds;
  }

  static getUnixTimestamp(): number {
    return Date.now() / 1000 + BrowserDRM.clockSkewSeconds;
  }

  static parseRfc2616Date(date: string): number | null {
    try {
      return new Date(date).getTime() / 1000;
    } catch (e) {
      return null;
    }
  }

  static handleClientResponseError(response: { status: number; headers: Record<string, string> }) {
    if (!response.headers) {
      throw new SkewAdjustmentError("No headers in response.");
    }
    const serverDate = response.headers["date"] || response.headers["Date"];
    if (!serverDate) {
      throw new SkewAdjustmentError("No server date in headers.");
    }
    const serverDateParsed = BrowserDRM.parseRfc2616Date(serverDate);
    if (serverDateParsed === null) {
      throw new SkewAdjustmentError(`Failed to parse server date: ${serverDate}`);
    }
    const clientDate = BrowserDRM.getUnixTimestamp();
    BrowserDRM.adjClockSkewSeconds(serverDateParsed - clientDate);
  }

  static async generateSecMsGec(): Promise<string> {
    return generateSecMsGecV2();
  }

  /**
   * Generates a random MUID (Machine Unique Identifier).
   * @returns Uppercase 32-character hex string
   */
  static generateMuid(): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  /**
   * Returns a copy of the given headers with a MUID cookie added.
   * @param headers - The original headers
   * @returns New headers object with Cookie header containing the MUID
   */
  static headersWithMuid(headers: Record<string, string>): Record<string, string> {
    return {
      ...headers,
      Cookie: `muid=${BrowserDRM.generateMuid()};`,
    };
  }
}
