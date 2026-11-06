import Foundation

/// Sec-MS-GEC v2 token. Same digest as the web `browser-drm.ts` port.
enum SecMsGec {
    private static let trustedClientToken = "6A5AA1D4EAFF4E9FB37E23D68491D6F4"
    private static let winEpoch = 11644473600.0
    private static let secondsToNanoseconds = 1e9

    private static let sha256Initial: [UInt32] = [
        0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
        0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
    ]
    private static let sha256State: [UInt32] = [
        0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A,
        0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2,
    ]
    private static let sha256Schedule: [UInt32] = [
        0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA,
        0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
        0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33,
        0xD258B060, 0x72766564,
    ]
    private static let sha256RoundConstants: [UInt32] = [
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
    ]
    private static let sha256Adjustment: UInt32 = 0xC9DC06A7
    private static let sha256Sigma0Adjustment: UInt32 = 0x059C0B80
    private static let sha256Sigma1Adjustment: UInt32 = 0x000B92C0
    private static let sha256BlockConstants: [UInt32] = {
        var constants = sha256RoundConstants
        constants[14] = sha256Adjustment
        return constants
    }()

    private static let cs64Coefficients: [(UInt32, UInt32)] = [
        (0xE82E91B1, 0xB32700D0),
        (0x44DE24C6, 0x88DFF51D),
        (0x3BEB65BC, 0x29514038),
        (0xC89C5933, 0xB328CBDF),
        (0x8D1EC211, 0xD405B4D5),
        (0x314EF5D5, 0x26E55F3C),
        (0xE92491B1, 0x607801C6),
        (0xF0A5B9D5, 0x82B2C1FB),
        (0x06064CF3, 0xFA51A3DA),
        (0xDA79FA60, 0x207CC464),
        (0xBED20560, 0x3C3C74F3),
        (0x89F9C9F8, 0xD2D14B61),
        (0x35FA38C6, 0xBB04A2C1),
        (0xCB49E3C6, 0xC5626167),
    ]
    private static let cs64Factor: UInt32 = 0x82893933
    private static let cs64Adjustment0: UInt32 = 0xF2F90B1A
    private static let cs64Adjustment1: UInt32 = 0x0B1A0000

    static func generateNow() -> String {
        generate(unixSeconds: Date().timeIntervalSince1970)
    }

    static func generate(unixSeconds: Double) -> String {
        var ticks = unixSeconds + winEpoch
        ticks -= ticks.truncatingRemainder(dividingBy: 300)
        ticks *= secondsToNanoseconds / 100
        let payload = (ticksText(ticks) + trustedClientToken).utf8
        let data = Array(payload)
        let parts = tokenHash(data)
        return parts.0 + "-" + parts.1
    }

    private static func ticksText(_ ticks: Double) -> String {
        String(format: "%.0f", locale: Locale(identifier: "en_US_POSIX"), arguments: [ticks])
    }

    private static func add(_ parts: UInt32...) -> UInt32 {
        var sum: UInt64 = 0
        for part in parts {
            sum += UInt64(part)
        }
        return UInt32(truncatingIfNeeded: sum)
    }

    private static func mul32(_ left: UInt32, _ right: UInt32) -> UInt32 {
        left &* right
    }

    private static func rotr(_ value: UInt32, _ bits: UInt32) -> UInt32 {
        (value &>> bits) | (value &<< (32 - bits))
    }

    private static func rol16(_ value: UInt32) -> UInt32 {
        (value &<< 16) | (value &>> 16)
    }

    private static func sigma0(_ value: UInt32) -> UInt32 {
        rotr(value, 7) ^ rotr(value, 18) ^ (value &>> 3)
    }

    private static func sigma1(_ value: UInt32) -> UInt32 {
        rotr(value, 17) ^ rotr(value, 19) ^ (value &>> 10)
    }

    private static func expandSha256Schedule(_ words: inout [UInt32], firstWord: Int) {
        var index = firstWord
        while index < 64 {
            let x = words[index - 2]
            let y = words[index - 15]
            words.append(add(sigma1(x), words[index - 7], sigma0(y), words[index - 16]))
            index += 1
        }
    }

    private static func sha256Rounds(_ state: [UInt32], _ words: [UInt32], firstRound: Int) -> [UInt32] {
        var a = state[0]
        var b = state[1]
        var c = state[2]
        var d = state[3]
        var e = state[4]
        var f = state[5]
        var g = state[6]
        var h = state[7]
        let constants = firstRound == 14 ? sha256BlockConstants : sha256RoundConstants
        var index = firstRound
        while index < 64 {
            let sum1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
            let choose = g ^ (e & (f ^ g))
            let t1 = add(h, sum1, choose, constants[index], words[index])
            let sum0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
            let majority = (a & b) | (c & (a | b))
            let t2 = add(sum0, majority)
            h = g
            g = f
            f = e
            e = add(d, t1)
            d = c
            c = b
            b = a
            a = add(t1, t2)
            index += 1
        }
        return [a, b, c, d, e, f, g, h]
    }

    private static func sha256Init(_ data: [UInt8]) -> [UInt32] {
        var words = [UInt32](repeating: 0, count: 14)
        words.append((UInt32(data[0]) << 16) | (UInt32(data[1]) << 8) | UInt32(data[2]))
        words.append(readU32BE(data, 3))
        var index = 16
        while index < 30 {
            var value = UInt64(sha256Schedule[index - 16])
            if index - 2 >= 14 {
                let mixed = sigma1(words[index - 2])
                let adjusted = index == 16 ? mixed ^ sha256Sigma1Adjustment : mixed
                value += UInt64(adjusted)
            }
            if index - 7 >= 14 {
                value += UInt64(words[index - 7])
            }
            if index - 15 >= 14 {
                let mixed = sigma0(words[index - 15])
                let adjusted = index == 29 ? mixed ^ sha256Sigma0Adjustment : mixed
                value += UInt64(adjusted)
            }
            words.append(UInt32(truncatingIfNeeded: value))
            index += 1
        }
        let sum = UInt64(sigma1(words[28]))
            + UInt64(words[23])
            + UInt64(sigma0(words[15]))
            + UInt64(words[14])
            + UInt64(sha256Adjustment)
        let tail = sum &- UInt64(sha256RoundConstants[14])
        words.append(UInt32(truncatingIfNeeded: tail))
        expandSha256Schedule(&words, firstWord: 31)
        let working = sha256Rounds(sha256State, words, firstRound: 14)
        return zip(sha256Initial, working).map { add($0.0, $0.1) }
    }

    private static func sha256Digest(_ data: [UInt8]) -> [UInt8] {
        if data.count < 7 {
            return []
        }
        let length = 57 + data.count
        let zeroCount = floorMod(55 - length, 64)
        let tail = Array(data[7...])
        var padded = tail
        padded.append(0x80)
        padded.append(contentsOf: [UInt8](repeating: 0, count: zeroCount))
        padded.append(contentsOf: [UInt8](repeating: 0, count: 8))
        let bitLength = UInt64(length) * 8
        let lengthOffset = padded.count - 8
        writeU32BE(&padded, lengthOffset, UInt32(truncatingIfNeeded: bitLength >> 32))
        writeU32BE(&padded, lengthOffset + 4, UInt32(truncatingIfNeeded: bitLength))

        var state = sha256Init(Array(data[0..<7]))
        var offset = 0
        while offset < padded.count {
            var words: [UInt32] = []
            var index = 0
            while index < 16 {
                words.append(readU32BE(padded, offset + index * 4))
                index += 1
            }
            expandSha256Schedule(&words, firstWord: 16)
            let working = sha256Rounds(state, words, firstRound: 0)
            state = zip(state, working).map { add($0.0, $0.1) }
            offset += 64
        }
        var digest = [UInt8](repeating: 0, count: 32)
        for index in 0..<8 {
            writeU32BE(&digest, index * 4, state[index])
        }
        return digest
    }

    private static func wordsLe4Even(_ data: [UInt8]) -> [UInt32] {
        let pad = (4 - (data.count % 4)) % 4
        var padded = data
        padded.append(contentsOf: [UInt8](repeating: 0, count: pad))
        var words: [UInt32] = []
        var offset = 0
        while offset < padded.count {
            words.append(readU32LE(padded, offset))
            offset += 4
        }
        if words.count % 2 == 1 {
            words.append(0)
        }
        return words
    }

    private static func cs64Digest(_ data: [UInt8], _ digest: [UInt8]) -> (UInt32, UInt32) {
        let keyA = readU32LE(digest, 0) | 1
        let keyB = readU32LE(digest, 4) | 1
        let factors = [mul32(keyA, cs64Factor), mul32(keyB, cs64Factor)]
        var terms: [UInt32] = []
        var offsets: [UInt32] = []
        for (index, pair) in cs64Coefficients.enumerated() {
            terms.append(mul32(pair.0, factors[index % 2]))
            offsets.append(pair.1)
        }
        var prefixed = [UInt8](repeating: 0, count: 1)
        prefixed.append(contentsOf: data)
        let payload = wordsLe4Even(prefixed)
        for (index, word) in payload.enumerated() {
            var term = mul32(word, index % 2 == 0 ? keyA : keyB)
            var offset = mul32(rol16(word), index % 2 == 0 ? 0xEF0569FB : 0xC31713DB)
            if index == 0 {
                term = add(term, mul32(cs64Adjustment0, factors[0]))
                offset = add(offset, cs64Adjustment1)
            }
            terms.append(term)
            offsets.append(offset)
        }

        var swapAcc: UInt64 = 0
        var swapLast: UInt32 = 0
        var state: UInt32 = 0
        var acc: UInt64 = 0
        var index = 0
        while index < terms.count {
            let x = terms[index]
            let y = terms[index + 1]
            var rotated = rol16(add(offsets[index], x))
            var mixed = mul32(rotated, 0x76F50F34)
            swapAcc += UInt64(add(mul32(rol16(mixed), 0xC3EFEA97), mixed))
            rotated = rol16(add(offsets[index + 1], y))
            mixed = mul32(rotated, 0x1881CE3C)
            swapLast = add(mul32(rol16(mixed), 0x35BD1EC9), mixed)
            swapAcc = (swapAcc + UInt64(swapLast)) & 0xFFFFFFFF

            state = add(mul32(state, keyA), x)
            state = mul32(rol16(state), 0xCF98B111)
            state = mul32(rol16(state), 0x87085B9F)
            state = mul32(rol16(state), 0x12CEB96D)
            state = mul32(rol16(state), 0x257E1D83)
            acc += UInt64(state)
            var folded = add(mul32(state, keyB), y)
            folded = mul32(rol16(folded), 0xA27416F5)
            folded = mul32(rol16(folded), 0xD38396FF)
            state = mul32(rol16(mul32(rol16(folded), 0x7C932B89)), 0xBFA49F69)
            acc = (acc + UInt64(state)) & 0xFFFFFFFF
            index += 2
        }
        return (swapLast ^ state, UInt32(truncatingIfNeeded: swapAcc) ^ UInt32(truncatingIfNeeded: acc))
    }

    private static func tokenHash(_ data: [UInt8]) -> (String, String) {
        let digest = sha256Digest(data)
        let cs64 = cs64Digest(data, digest)
        var packed = [UInt8](repeating: 0, count: 8)
        writeU32LE(&packed, 0, cs64.0)
        writeU32LE(&packed, 4, cs64.1)
        return (hex(packed), hex(digest))
    }

    private static func floorMod(_ value: Int, _ divisor: Int) -> Int {
        let remainder = value % divisor
        return remainder >= 0 ? remainder : remainder + divisor
    }

    private static func readU32BE(_ data: [UInt8], _ offset: Int) -> UInt32 {
        (UInt32(data[offset]) << 24)
            | (UInt32(data[offset + 1]) << 16)
            | (UInt32(data[offset + 2]) << 8)
            | UInt32(data[offset + 3])
    }

    private static func readU32LE(_ data: [UInt8], _ offset: Int) -> UInt32 {
        UInt32(data[offset])
            | (UInt32(data[offset + 1]) << 8)
            | (UInt32(data[offset + 2]) << 16)
            | (UInt32(data[offset + 3]) << 24)
    }

    private static func writeU32BE(_ data: inout [UInt8], _ offset: Int, _ value: UInt32) {
        data[offset] = UInt8((value >> 24) & 0xFF)
        data[offset + 1] = UInt8((value >> 16) & 0xFF)
        data[offset + 2] = UInt8((value >> 8) & 0xFF)
        data[offset + 3] = UInt8(value & 0xFF)
    }

    private static func writeU32LE(_ data: inout [UInt8], _ offset: Int, _ value: UInt32) {
        data[offset] = UInt8(value & 0xFF)
        data[offset + 1] = UInt8((value >> 8) & 0xFF)
        data[offset + 2] = UInt8((value >> 16) & 0xFF)
        data[offset + 3] = UInt8((value >> 24) & 0xFF)
    }

    private static func hex(_ bytes: [UInt8]) -> String {
        bytes.map { String(format: "%02X", $0) }.joined()
    }
}
