package com.keepcape.plugin.capacitor.tts;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Sec-MS-GEC v2 token. Same digest as the web {@code browser-drm.ts} port:
 * a precomputed SHA-256 state plus CS64, formatted as {@code <16 hex>-<64 hex>}.
 */
final class SecMsGec {
    private static final String TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
    private static final double WIN_EPOCH = 11644473600.0;
    private static final double S_TO_NS = 1e9;

    private static final int[] SHA256_INITIAL = {
            0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
            0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
    };
    private static final int[] SHA256_STATE = {
            0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A,
            0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2,
    };
    private static final int[] SHA256_SCHEDULE = {
            0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA,
            0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
            0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33,
            0xD258B060, 0x72766564,
    };
    private static final int[] SHA256_ROUND_CONSTANTS = {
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
    };
    private static final int SHA256_ADJUSTMENT = 0xC9DC06A7;
    private static final int SHA256_SIGMA0_ADJUSTMENT = 0x059C0B80;
    private static final int SHA256_SIGMA1_ADJUSTMENT = 0x000B92C0;
    private static final int[] SHA256_BLOCK_CONSTANTS = blockConstants();

    private static final int[][] CS64_COEFFICIENTS = {
            {0xE82E91B1, 0xB32700D0},
            {0x44DE24C6, 0x88DFF51D},
            {0x3BEB65BC, 0x29514038},
            {0xC89C5933, 0xB328CBDF},
            {0x8D1EC211, 0xD405B4D5},
            {0x314EF5D5, 0x26E55F3C},
            {0xE92491B1, 0x607801C6},
            {0xF0A5B9D5, 0x82B2C1FB},
            {0x06064CF3, 0xFA51A3DA},
            {0xDA79FA60, 0x207CC464},
            {0xBED20560, 0x3C3C74F3},
            {0x89F9C9F8, 0xD2D14B61},
            {0x35FA38C6, 0xBB04A2C1},
            {0xCB49E3C6, 0xC5626167},
    };
    private static final int CS64_FACTOR = 0x82893933;
    private static final int CS64_ADJUSTMENT0 = 0xF2F90B1A;
    private static final int CS64_ADJUSTMENT1 = 0x0B1A0000;

    private SecMsGec() {
    }

    static String generateNow() {
        return generate(System.currentTimeMillis() / 1000.0);
    }

    /** @param unixSeconds same input as the web {@code generateSecMsGecV2} override */
    static String generate(double unixSeconds) {
        double ticks = unixSeconds + WIN_EPOCH;
        ticks -= ticks % 300.0;
        ticks *= S_TO_NS / 100.0;
        String ticksText = new BigDecimal(ticks).setScale(0, RoundingMode.HALF_UP).toPlainString();
        byte[] data = (ticksText + TRUSTED_CLIENT_TOKEN).getBytes(StandardCharsets.US_ASCII);
        String[] parts = tokenHash(data);
        return parts[0] + "-" + parts[1];
    }

    private static int[] blockConstants() {
        int[] constants = Arrays.copyOf(SHA256_ROUND_CONSTANTS, SHA256_ROUND_CONSTANTS.length);
        constants[14] = SHA256_ADJUSTMENT;
        return constants;
    }

    private static int u32(long value) {
        return (int) value;
    }

    private static int add(int... parts) {
        long sum = 0;
        for (int part : parts) {
            sum += part & 0xFFFFFFFFL;
        }
        return (int) sum;
    }

    private static int mul32(int left, int right) {
        return (int) ((left & 0xFFFFFFFFL) * (right & 0xFFFFFFFFL));
    }

    private static int rotr(int value, int bits) {
        return Integer.rotateRight(value, bits);
    }

    private static int rol16(int value) {
        return Integer.rotateLeft(value, 16);
    }

    private static int sigma0(int value) {
        return rotr(value, 7) ^ rotr(value, 18) ^ (value >>> 3);
    }

    private static int sigma1(int value) {
        return rotr(value, 17) ^ rotr(value, 19) ^ (value >>> 10);
    }

    private static void expandSha256Schedule(List<Integer> words, int firstWord) {
        for (int index = firstWord; index < 64; index++) {
            int x = words.get(index - 2);
            int y = words.get(index - 15);
            words.add(add(sigma1(x), words.get(index - 7), sigma0(y), words.get(index - 16)));
        }
    }

    private static int[] sha256Rounds(int[] state, List<Integer> words, int firstRound) {
        int a = state[0];
        int b = state[1];
        int c = state[2];
        int d = state[3];
        int e = state[4];
        int f = state[5];
        int g = state[6];
        int h = state[7];
        int[] constants = firstRound == 14 ? SHA256_BLOCK_CONSTANTS : SHA256_ROUND_CONSTANTS;
        for (int index = firstRound; index < 64; index++) {
            int sum1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
            int choose = g ^ (e & (f ^ g));
            int t1 = add(h, sum1, choose, constants[index], words.get(index));
            int sum0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
            int majority = (a & b) | (c & (a | b));
            int t2 = add(sum0, majority);
            h = g;
            g = f;
            f = e;
            e = add(d, t1);
            d = c;
            c = b;
            b = a;
            a = add(t1, t2);
        }
        return new int[]{a, b, c, d, e, f, g, h};
    }

    private static int[] sha256Init(byte[] data) {
        List<Integer> words = new ArrayList<>(64);
        for (int index = 0; index < 14; index++) {
            words.add(0);
        }
        words.add(((data[0] & 0xFF) << 16) | ((data[1] & 0xFF) << 8) | (data[2] & 0xFF));
        words.add(readU32BE(data, 3));
        for (int index = 16; index < 30; index++) {
            long value = SHA256_SCHEDULE[index - 16] & 0xFFFFFFFFL;
            if (index - 2 >= 14) {
                int mixed = sigma1(words.get(index - 2));
                value += (index == 16 ? mixed ^ SHA256_SIGMA1_ADJUSTMENT : mixed) & 0xFFFFFFFFL;
            }
            if (index - 7 >= 14) {
                value += words.get(index - 7) & 0xFFFFFFFFL;
            }
            if (index - 15 >= 14) {
                int mixed = sigma0(words.get(index - 15));
                value += (index == 29 ? mixed ^ SHA256_SIGMA0_ADJUSTMENT : mixed) & 0xFFFFFFFFL;
            }
            words.add((int) value);
        }
        long tail = (sigma1(words.get(28)) & 0xFFFFFFFFL)
                + (words.get(23) & 0xFFFFFFFFL)
                + (sigma0(words.get(15)) & 0xFFFFFFFFL)
                + (words.get(14) & 0xFFFFFFFFL)
                + (SHA256_ADJUSTMENT & 0xFFFFFFFFL)
                - (SHA256_ROUND_CONSTANTS[14] & 0xFFFFFFFFL);
        words.add((int) tail);
        expandSha256Schedule(words, 31);
        int[] working = sha256Rounds(SHA256_STATE, words, 14);
        int[] state = new int[8];
        for (int index = 0; index < 8; index++) {
            state[index] = add(SHA256_INITIAL[index], working[index]);
        }
        return state;
    }

    private static byte[] sha256Digest(byte[] data) {
        if (data.length < 7) {
            throw new IllegalArgumentException("Token salt must contain at least seven bytes");
        }
        int length = 57 + data.length;
        int zeroCount = Math.floorMod(55 - length, 64);
        int tailLength = data.length - 7;
        byte[] padded = new byte[tailLength + 1 + zeroCount + 8];
        System.arraycopy(data, 7, padded, 0, tailLength);
        padded[tailLength] = (byte) 0x80;
        long bitLength = (long) length * 8L;
        int lengthOffset = padded.length - 8;
        writeU32BE(padded, lengthOffset, u32(bitLength >>> 32));
        writeU32BE(padded, lengthOffset + 4, u32(bitLength));

        int[] state = sha256Init(Arrays.copyOfRange(data, 0, 7));
        for (int offset = 0; offset < padded.length; offset += 64) {
            List<Integer> words = new ArrayList<>(64);
            for (int index = 0; index < 16; index++) {
                words.add(readU32BE(padded, offset + index * 4));
            }
            expandSha256Schedule(words, 16);
            int[] working = sha256Rounds(state, words, 0);
            for (int index = 0; index < 8; index++) {
                state[index] = add(state[index], working[index]);
            }
        }
        byte[] digest = new byte[32];
        for (int index = 0; index < 8; index++) {
            writeU32BE(digest, index * 4, state[index]);
        }
        return digest;
    }

    private static List<Integer> wordsLe4Even(byte[] data) {
        int pad = (4 - (data.length % 4)) % 4;
        byte[] padded = Arrays.copyOf(data, data.length + pad);
        List<Integer> words = new ArrayList<>();
        for (int offset = 0; offset < padded.length; offset += 4) {
            words.add(readU32LE(padded, offset));
        }
        if (words.size() % 2 == 1) {
            words.add(0);
        }
        return words;
    }

    private static int[] cs64Digest(byte[] data, byte[] digest) {
        int keyA = readU32LE(digest, 0) | 1;
        int keyB = readU32LE(digest, 4) | 1;
        int[] factors = {mul32(keyA, CS64_FACTOR), mul32(keyB, CS64_FACTOR)};
        List<Integer> terms = new ArrayList<>();
        List<Integer> offsets = new ArrayList<>();
        for (int index = 0; index < CS64_COEFFICIENTS.length; index++) {
            terms.add(mul32(CS64_COEFFICIENTS[index][0], factors[index % 2]));
            offsets.add(CS64_COEFFICIENTS[index][1]);
        }
        byte[] prefixed = new byte[data.length + 1];
        System.arraycopy(data, 0, prefixed, 1, data.length);
        List<Integer> payload = wordsLe4Even(prefixed);
        for (int index = 0; index < payload.size(); index++) {
            int word = payload.get(index);
            int term = mul32(word, index % 2 == 0 ? keyA : keyB);
            int offset = mul32(rol16(word), index % 2 == 0 ? 0xEF0569FB : 0xC31713DB);
            if (index == 0) {
                term = add(term, mul32(CS64_ADJUSTMENT0, factors[0]));
                offset = add(offset, CS64_ADJUSTMENT1);
            }
            terms.add(term);
            offsets.add(offset);
        }

        long swapAcc = 0;
        int swapLast = 0;
        int state = 0;
        long acc = 0;
        for (int index = 0; index < terms.size(); index += 2) {
            int x = terms.get(index);
            int y = terms.get(index + 1);
            int rotated = rol16(add(offsets.get(index), x));
            int mixed = mul32(rotated, 0x76F50F34);
            swapAcc += add(mul32(rol16(mixed), 0xC3EFEA97), mixed) & 0xFFFFFFFFL;
            rotated = rol16(add(offsets.get(index + 1), y));
            mixed = mul32(rotated, 0x1881CE3C);
            swapLast = add(mul32(rol16(mixed), 0x35BD1EC9), mixed);
            swapAcc = (swapAcc + (swapLast & 0xFFFFFFFFL)) & 0xFFFFFFFFL;

            state = add(mul32(state, keyA), x);
            state = mul32(rol16(state), 0xCF98B111);
            state = mul32(rol16(state), 0x87085B9F);
            state = mul32(rol16(state), 0x12CEB96D);
            state = mul32(rol16(state), 0x257E1D83);
            acc += state & 0xFFFFFFFFL;
            int folded = add(mul32(state, keyB), y);
            folded = mul32(rol16(folded), 0xA27416F5);
            folded = mul32(rol16(folded), 0xD38396FF);
            state = mul32(rol16(mul32(rol16(folded), 0x7C932B89)), 0xBFA49F69);
            acc = (acc + (state & 0xFFFFFFFFL)) & 0xFFFFFFFFL;
        }
        return new int[]{swapLast ^ u32(state), u32(swapAcc) ^ u32(acc)};
    }

    private static String[] tokenHash(byte[] data) {
        byte[] digest = sha256Digest(data);
        int[] cs64 = cs64Digest(data, digest);
        byte[] packed = new byte[8];
        writeU32LE(packed, 0, cs64[0]);
        writeU32LE(packed, 4, cs64[1]);
        return new String[]{toHex(packed), toHex(digest)};
    }

    private static int readU32BE(byte[] data, int offset) {
        return ((data[offset] & 0xFF) << 24)
                | ((data[offset + 1] & 0xFF) << 16)
                | ((data[offset + 2] & 0xFF) << 8)
                | (data[offset + 3] & 0xFF);
    }

    private static int readU32LE(byte[] data, int offset) {
        return (data[offset] & 0xFF)
                | ((data[offset + 1] & 0xFF) << 8)
                | ((data[offset + 2] & 0xFF) << 16)
                | ((data[offset + 3] & 0xFF) << 24);
    }

    private static void writeU32BE(byte[] data, int offset, int value) {
        data[offset] = (byte) (value >>> 24);
        data[offset + 1] = (byte) (value >>> 16);
        data[offset + 2] = (byte) (value >>> 8);
        data[offset + 3] = (byte) value;
    }

    private static void writeU32LE(byte[] data, int offset, int value) {
        data[offset] = (byte) value;
        data[offset + 1] = (byte) (value >>> 8);
        data[offset + 2] = (byte) (value >>> 16);
        data[offset + 3] = (byte) (value >>> 24);
    }

    private static String toHex(byte[] bytes) {
        char[] hex = new char[bytes.length * 2];
        char[] alphabet = "0123456789ABCDEF".toCharArray();
        for (int index = 0; index < bytes.length; index++) {
            int value = bytes[index] & 0xFF;
            hex[index * 2] = alphabet[value >>> 4];
            hex[index * 2 + 1] = alphabet[value & 0x0F];
        }
        return new String(hex);
    }
}
