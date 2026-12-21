/*!
 * xxHash - Extremely Fast Hash algorithm
 * Header File
 * Copyright (C) 2012-2020 Yann Collet
 *
 * BSD 2-Clause License (https://www.opensource.org/licenses/bsd-license.php)
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are
 * met:
 *
 *    * Redistributions of source code must retain the above copyright
 *      notice, this list of conditions and the following disclaimer.
 *    * Redistributions in binary form must reproduce the above
 *      copyright notice, this list of conditions and the following disclaimer
 *      in the documentation and/or other materials provided with the
 *      distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
 * "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
 * LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
 * A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
 * OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
 * SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
 * LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
 * DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
 * THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 *
 * You can contact the author at:
 *   - xxHash homepage: https://www.xxhash.com
 *   - xxHash source repository: https://github.com/Cyan4973/xxHash
 */

// Adapted from PHP 8.4.10 ext/hash/xxhash/xxhash.h (xxHash v0.8.1),
// XXH3_len_{1to3,4to8,9to16}_64b, seed zero. Sole purpose: compare
// shingle frequencies to Laravel Draft::store. Never use for security.
const u64 = (x: bigint) => BigInt.asUintN(64, x);
const rotate = (x: bigint, n: bigint) => u64(x << n) | (x >> (64n - n));
// The public XXH3_kSecret words at byte offsets 0–55, read little endian.
const flip32 = 0x396cfeb8 ^ 0xbe4ba423;
const flip8 = 0x1cad21f72c81017cn ^ 0xdb979083e96dd4den;
const flip24 = 0x1f67b3b7a4a44072n ^ 0x78e5c0cc4ee679cbn;
const flip40 = 0x2172ffcc7dd05a82n ^ 0x8e2443f7744608b8n;

function shingle(
    input: DataView,
    start: number,
    end: number,
    scratch: DataView,
) {
    const n = end - start;
    if (n < 1 || n > 16) throw RangeError("Expected 1–4 UTF-8 code points");
    if (n < 4) {
        const packed =
            (input.getUint8(start) << 16) |
            (input.getUint8(start + (n >> 1)) << 24) |
            input.getUint8(end - 1) |
            (n << 8);
        let v = BigInt((packed ^ flip32) >>> 0);
        v = u64((v ^ (v >> 33n)) * 0xc2b2ae3d27d4eb4fn);
        v = u64((v ^ (v >> 29n)) * 0x165667b19e3779f9n);
        return v ^ (v >> 32n);
    }
    if (n <= 8) {
        const high = BigInt(input.getUint32(start, true)),
            low = BigInt(input.getUint32(end - 4, true));
        let v = ((high << 32n) | low) ^ flip8;
        v ^= rotate(v, 49n) ^ rotate(v, 24n);
        v = u64(v * 0x9fb21c651e98df25n);
        v ^= (v >> 35n) + BigInt(n);
        v = u64(v * 0x9fb21c651e98df25n);
        return v ^ (v >> 28n);
    }
    const lo = input.getBigUint64(start, true) ^ flip24,
        hi = input.getBigUint64(end - 8, true) ^ flip40;
    scratch.setBigUint64(0, lo, true);
    const swapped = scratch.getBigUint64(0);
    const product = lo * hi,
        folded = u64(product) ^ (product >> 64n);
    let v = u64(BigInt(n) + swapped + hi + folded);
    v = u64((v ^ (v >> 37n)) * 0x165667919e3779f9n);
    return v ^ (v >> 32n);
}

export const normalizeDraft = (s: string) =>
    s
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "");

// The input has already gone through normalizeDraft, also used for the
// exact fingerprint and opening/ending comparisons. UTF-8 boundaries keep
// supplementary characters intact without allocating strings per shingle.
export function draftSimilarity(normalized: string) {
    const bytes = new TextEncoder().encode(normalized);
    const positions: number[] = [];
    for (let i = 0; i < bytes.length; i++)
        if ((bytes[i]! & 0xc0) !== 0x80) positions.push(i);
    const input = new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
    );
    const bits = new DataView(new ArrayBuffer(8)),
        weights = new Int32Array(64);
    // Keep repeated shingles and all three shrinking suffixes, as in PHP.
    for (let i = 0; i < positions.length; i++) {
        const value = shingle(
            input,
            positions[i]!,
            positions[i + 4] ?? bytes.length,
            bits,
        );
        bits.setBigUint64(0, value);
        // hash('xxh3', ..., true) returns big-endian bytes. Draft reads
        // each byte from its least significant bit to its most significant.
        for (let j = 0; j < 8; j++) {
            const byte = bits.getUint8(j);
            for (let k = 0; k < 8; k++) {
                const n = j * 8 + k;
                weights[n] = weights[n]! + ((byte >> k) & 1 ? 1 : -1);
            }
        }
    }
    let result = "";
    for (let i = 0; i < 64; i += 4) {
        let nibble = 0;
        for (let j = 0; j < 4; j++)
            nibble = nibble * 2 + Number(weights[i + j]! > 0);
        result += nibble.toString(16);
    }
    return result;
}

const ones = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
export function similarityDistance(a: string, b: string) {
    // Reject signatures from incompatible experimental formats.
    if (!/^[0-9a-f]{16}$/.test(a) || !/^[0-9a-f]{16}$/.test(b))
        throw Error("Incompatible draft signature");
    let count = 0;
    for (let i = 0; i < 16; i++)
        count += ones[parseInt(a[i]!, 16) ^ parseInt(b[i]!, 16)]!;
    return count;
}
