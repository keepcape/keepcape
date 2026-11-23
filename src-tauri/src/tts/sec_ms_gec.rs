//! Sec-MS-GEC v2. Same digest as `SecMsGec.java` and the web `browser-drm.ts` port.

const TRUSTED_CLIENT_TOKEN: &str = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const WIN_EPOCH: f64 = 11_644_473_600.0;

const SHA256_INITIAL: [u32; 8] = [
    0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
];
const SHA256_STATE: [u32; 8] = [
    0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A, 0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2,
];
const SHA256_SCHEDULE: [u32; 14] = [
    0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA, 0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
    0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33, 0xD258B060, 0x72766564,
];
const SHA256_ROUND_CONSTANTS: [u32; 64] = [
    0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
    0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
    0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
    0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
    0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
    0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
    0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
    0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
];
const SHA256_ADJUSTMENT: u32 = 0xC9DC06A7;
const SHA256_SIGMA0_ADJUSTMENT: u32 = 0x059C0B80;
const SHA256_SIGMA1_ADJUSTMENT: u32 = 0x000B92C0;

const CS64_COEFFICIENTS: [[u32; 2]; 14] = [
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
const CS64_FACTOR: u32 = 0x82893933;
const CS64_ADJUSTMENT0: u32 = 0xF2F90B1A;
const CS64_ADJUSTMENT1: u32 = 0x0B1A0000;

pub fn generate(unix_seconds: f64) -> String {
    let mut ticks = unix_seconds + WIN_EPOCH;
    ticks -= ticks % 300.0;
    ticks *= 1e7;
    let ticks_text = format!("{}", ticks.round() as u64);
    let data = format!("{ticks_text}{TRUSTED_CLIENT_TOKEN}").into_bytes();
    let (checksum, digest) = token_hash(&data);
    format!("{}-{}", to_hex(&checksum), to_hex(&digest))
}

pub fn generate_now() -> String {
    let unix_seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs_f64())
        .unwrap_or(0.0);
    generate(unix_seconds)
}

fn block_constants() -> [u32; 64] {
    let mut constants = SHA256_ROUND_CONSTANTS;
    constants[14] = SHA256_ADJUSTMENT;
    constants
}

fn add(parts: &[u32]) -> u32 {
    parts.iter().fold(0, |sum, part| sum.wrapping_add(*part))
}

fn rotr(value: u32, bits: u32) -> u32 {
    value.rotate_right(bits)
}

fn rol16(value: u32) -> u32 {
    value.rotate_left(16)
}

fn sigma0(value: u32) -> u32 {
    rotr(value, 7) ^ rotr(value, 18) ^ (value >> 3)
}

fn sigma1(value: u32) -> u32 {
    rotr(value, 17) ^ rotr(value, 19) ^ (value >> 10)
}

fn expand_sha256_schedule(words: &mut Vec<u32>, first_word: usize) {
    for index in first_word..64 {
        let x = words[index - 2];
        let y = words[index - 15];
        words.push(add(&[
            sigma1(x),
            words[index - 7],
            sigma0(y),
            words[index - 16],
        ]));
    }
}

fn sha256_rounds(state: &[u32; 8], words: &[u32], first_round: usize) -> [u32; 8] {
    let mut a = state[0];
    let mut b = state[1];
    let mut c = state[2];
    let mut d = state[3];
    let mut e = state[4];
    let mut f = state[5];
    let mut g = state[6];
    let mut h = state[7];
    let constants = if first_round == 14 {
        block_constants()
    } else {
        SHA256_ROUND_CONSTANTS
    };
    for index in first_round..64 {
        let sum1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        let choose = g ^ (e & (f ^ g));
        let t1 = add(&[h, sum1, choose, constants[index], words[index]]);
        let sum0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        let majority = (a & b) | (c & (a | b));
        let t2 = add(&[sum0, majority]);
        h = g;
        g = f;
        f = e;
        e = add(&[d, t1]);
        d = c;
        c = b;
        b = a;
        a = add(&[t1, t2]);
    }
    [a, b, c, d, e, f, g, h]
}

fn sha256_init(data: &[u8]) -> [u32; 8] {
    let mut words = vec![0u32; 14];
    words.push(((data[0] as u32) << 16) | ((data[1] as u32) << 8) | (data[2] as u32));
    words.push(read_u32_be(data, 3));
    for index in 16..30 {
        let mut value = SHA256_SCHEDULE[index - 16];
        if index - 2 >= 14 {
            let mixed = sigma1(words[index - 2]);
            value = value.wrapping_add(if index == 16 {
                mixed ^ SHA256_SIGMA1_ADJUSTMENT
            } else {
                mixed
            });
        }
        if index - 7 >= 14 {
            value = value.wrapping_add(words[index - 7]);
        }
        if index - 15 >= 14 {
            let mixed = sigma0(words[index - 15]);
            value = value.wrapping_add(if index == 29 {
                mixed ^ SHA256_SIGMA0_ADJUSTMENT
            } else {
                mixed
            });
        }
        words.push(value);
    }
    let tail = sigma1(words[28])
        .wrapping_add(words[23])
        .wrapping_add(sigma0(words[15]))
        .wrapping_add(words[14])
        .wrapping_add(SHA256_ADJUSTMENT)
        .wrapping_sub(SHA256_ROUND_CONSTANTS[14]);
    words.push(tail);
    expand_sha256_schedule(&mut words, 31);
    let working = sha256_rounds(&SHA256_STATE, &words, 14);
    let mut state = [0u32; 8];
    for index in 0..8 {
        state[index] = add(&[SHA256_INITIAL[index], working[index]]);
    }
    state
}

fn sha256_digest(data: &[u8]) -> [u8; 32] {
    let length = 57 + data.len() as i32;
    let zero_count = floor_mod(55 - length, 64) as usize;
    let tail_length = data.len() - 7;
    let mut padded = vec![0u8; tail_length + 1 + zero_count + 8];
    padded[..tail_length].copy_from_slice(&data[7..]);
    padded[tail_length] = 0x80;
    let bit_length = (length as u64).wrapping_mul(8);
    let length_offset = padded.len() - 8;
    write_u32_be(&mut padded, length_offset, (bit_length >> 32) as u32);
    write_u32_be(&mut padded, length_offset + 4, bit_length as u32);

    let mut state = sha256_init(&data[..7]);
    let mut offset = 0;
    while offset < padded.len() {
        let mut words = Vec::with_capacity(64);
        for index in 0..16 {
            words.push(read_u32_be(&padded, offset + index * 4));
        }
        expand_sha256_schedule(&mut words, 16);
        let working = sha256_rounds(&state, &words, 0);
        for index in 0..8 {
            state[index] = add(&[state[index], working[index]]);
        }
        offset += 64;
    }
    let mut digest = [0u8; 32];
    for index in 0..8 {
        write_u32_be(&mut digest, index * 4, state[index]);
    }
    digest
}

fn words_le4_even(data: &[u8]) -> Vec<u32> {
    let pad = (4 - (data.len() % 4)) % 4;
    let mut padded = data.to_vec();
    padded.extend(std::iter::repeat_n(0, pad));
    let mut words = Vec::new();
    let mut offset = 0;
    while offset < padded.len() {
        words.push(read_u32_le(&padded, offset));
        offset += 4;
    }
    if words.len() % 2 == 1 {
        words.push(0);
    }
    words
}

fn cs64_digest(data: &[u8], digest: &[u8]) -> [u32; 2] {
    let key_a = read_u32_le(digest, 0) | 1;
    let key_b = read_u32_le(digest, 4) | 1;
    let factors = [
        key_a.wrapping_mul(CS64_FACTOR),
        key_b.wrapping_mul(CS64_FACTOR),
    ];
    let mut terms = Vec::new();
    let mut offsets = Vec::new();
    for (index, pair) in CS64_COEFFICIENTS.iter().enumerate() {
        terms.push(pair[0].wrapping_mul(factors[index % 2]));
        offsets.push(pair[1]);
    }
    let mut prefixed = vec![0u8; data.len() + 1];
    prefixed[1..].copy_from_slice(data);
    let payload = words_le4_even(&prefixed);
    for (index, word) in payload.iter().copied().enumerate() {
        let key = if index % 2 == 0 { key_a } else { key_b };
        let mut term = word.wrapping_mul(key);
        let rotate_factor = if index % 2 == 0 {
            0xEF0569FB
        } else {
            0xC31713DB
        };
        let mut offset = rol16(word).wrapping_mul(rotate_factor);
        if index == 0 {
            term = add(&[term, CS64_ADJUSTMENT0.wrapping_mul(factors[0])]);
            offset = add(&[offset, CS64_ADJUSTMENT1]);
        }
        terms.push(term);
        offsets.push(offset);
    }

    let mut swap_acc = 0u32;
    let mut swap_last = 0u32;
    let mut state = 0u32;
    let mut acc = 0u32;
    let mut index = 0;
    while index < terms.len() {
        let x = terms[index];
        let y = terms[index + 1];
        let mut rotated = rol16(add(&[offsets[index], x]));
        let mut mixed = rotated.wrapping_mul(0x76F50F34);
        swap_acc = swap_acc.wrapping_add(add(&[rol16(mixed).wrapping_mul(0xC3EFEA97), mixed]));
        rotated = rol16(add(&[offsets[index + 1], y]));
        mixed = rotated.wrapping_mul(0x1881CE3C);
        swap_last = add(&[rol16(mixed).wrapping_mul(0x35BD1EC9), mixed]);
        swap_acc = swap_acc.wrapping_add(swap_last);

        state = add(&[state.wrapping_mul(key_a), x]);
        state = rol16(state).wrapping_mul(0xCF98B111);
        state = rol16(state).wrapping_mul(0x87085B9F);
        state = rol16(state).wrapping_mul(0x12CEB96D);
        state = rol16(state).wrapping_mul(0x257E1D83);
        acc = acc.wrapping_add(state);
        let mut folded = add(&[state.wrapping_mul(key_b), y]);
        folded = rol16(folded).wrapping_mul(0xA27416F5);
        folded = rol16(folded).wrapping_mul(0xD38396FF);
        state = rol16(rol16(folded).wrapping_mul(0x7C932B89)).wrapping_mul(0xBFA49F69);
        acc = acc.wrapping_add(state);
        index += 2;
    }
    [swap_last ^ state, swap_acc ^ acc]
}

fn token_hash(data: &[u8]) -> ([u8; 8], [u8; 32]) {
    let digest = sha256_digest(data);
    let cs64 = cs64_digest(data, &digest);
    let mut packed = [0u8; 8];
    write_u32_le(&mut packed, 0, cs64[0]);
    write_u32_le(&mut packed, 4, cs64[1]);
    (packed, digest)
}

fn read_u32_be(data: &[u8], offset: usize) -> u32 {
    u32::from_be_bytes(data[offset..offset + 4].try_into().expect("u32"))
}

fn read_u32_le(data: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes(data[offset..offset + 4].try_into().expect("u32"))
}

fn write_u32_be(data: &mut [u8], offset: usize, value: u32) {
    data[offset..offset + 4].copy_from_slice(&value.to_be_bytes());
}

fn write_u32_le(data: &mut [u8], offset: usize, value: u32) {
    data[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
}

fn floor_mod(value: i32, modulus: i32) -> i32 {
    let remainder = value % modulus;
    if remainder < 0 {
        remainder + modulus
    } else {
        remainder
    }
}

fn to_hex(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 16] = b"0123456789ABCDEF";
    let mut hex = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        hex.push(ALPHABET[(byte >> 4) as usize] as char);
        hex.push(ALPHABET[(byte & 0x0F) as usize] as char);
    }
    hex
}

#[cfg(test)]
mod tests {
    use super::generate;

    #[test]
    fn matches_edge_window() {
        assert_eq!(
            generate(1_791_888_000.0),
            "492D7694A183A45E-56E821F95D4579C5B7C7E33DC7303FF379EC36D510213555BBBB9EB17EF15876"
        );
    }
}
