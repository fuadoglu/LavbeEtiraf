import { expect, test } from "vitest";
import {
    normalizeDraft,
    draftSimilarity,
    similarityDistance,
} from "../src/automation-similarity";

// Frozen PHP 8.4 outputs from Draft::normalized and Draft::store's
// hash('xxh3', $shingle, true) loop, including repeated whole phrases.
// bytes1…bytes16 exercise every possible length of a UTF-8 shingle.
const vectors: [string, string, string][] = [
    ["en", "A raincoat, a raincoat and a long train ride.", "1172287435fe6d89"],
    ["de", "Wenn der Wind weht, wenn der Wind weht.", "c11651a883af12d2"],
    ["fr", "À l’arrêt, à l’arrêt, je relis mon billet.", "a44fa8854475bd78"],
    ["nl", "Op de fiets, op de fiets naar het park.", "97a66156766fd0be"],
    ["sv", "På väg hem, på väg hem med två bröd.", "0e1989aa099af892"],
    ["nb", "På kjøkkenet, på kjøkkenet står en kopp.", "72a9e71a26e01813"],
    ["da", "Små blå både, små blå både ved broen.", "521f5645af11227b"],
    ["fi", "Yöjuna, yöjuna ja yksi avoin ikkuna.", "c78729cb9d9972c8"],
    [
        "ja",
        "こだま、こだま。あの木の向こうにも、あの木の向こうにも。",
        "2b18259941e0cd4b",
    ],
    ["ko", "골목길 골목길 눈 쌓인 골목길.", "5fe18761285c4c89"],
    ["es", "Año tras año, vuelven las cigüeñas.", "d0f8009509030178"],
    ["it", "Un caffè, un caffè e una sedia vuota.", "d8e31cc21d5150ff"],
    ["pt-BR", "Pão de queijo, pão de queijo e um café.", "634993044cf26abb"],
    ["pl", "Żółty liść, żółty liść na ławce.", "f3ba8da0ad6401a2"],
    ["tr", "İlk ışıkta, ilk ışıkta çay içtim.", "c8c821908100b182"],
    ["az", "Yağış yağır, yağış yağır, küçə yenə boşdur.", "4cad30ae24145e41"],
    ["ru", "Тихий вечер, тихий вечер у реки.", "099d7e946f5cf0e3"],
    ["mixed", "İŞIQ 東京 마을 лес 𐐀𐐁𐐂𐐃 １２３ x② «𝒜» 😶‍🌫️", "18b56f143d6891c2"],
    ["repeat", "ababababababababababbaababab", "356bac6123e12afe"],
    ["empty", "?!🍎", "0000000000000000"],
    ["bytes1", "z", "2ae59bbb1771b50d"],
    ["bytes2", "ə", "0d8cd6f4b385a6b5"],
    ["bytes3", "水", "b96793d13b82f2f9"],
    ["bytes4", "𐐷", "d751837ae8eb722b"],
    ["bytes5", "𐐷z", "2861831804018401"],
    ["bytes6", "𐐷ə", "0108046422800221"],
    ["bytes7", "𐐷水", "a82090c11a02d038"],
    ["bytes8", "𐐷𐐷", "1641825888c82001"],
    ["bytes9", "𐐷𐐷z", "6c75c3980731d509"],
    ["bytes10", "𐐷𐐷ə", "8d0d5feda3c1b227"],
    ["bytes11", "𐐷𐐷水", "aa6593d91a5af279"],
    ["bytes12", "𐐷𐐷𐐷", "9753827c8bcd6401"],
    ["bytes13", "𐐷𐐷𐐷z", "6061831807110401"],
    ["bytes14", "𐐷𐐷𐐷ə", "89081de901c0a221"],
    ["bytes15", "𐐷𐐷𐐷水", "aa2181c11a42d028"],
    ["bytes16", "𐐷𐐷𐐷𐐷", "1643807c834d6001"],
];
test.each(vectors)(
    "matches Laravel's full 64-bit signature for %s",
    (_, text, expected) => {
        expect(draftSimilarity(normalizeDraft(text))).toBe(expected);
    },
);

test("Hamming distance counts bits, including leading zeroes. Legacy experimental formats are rejected", () => {
    const zeroes = "0000000000000000";
    expect(similarityDistance(zeroes, zeroes)).toBe(0);
    expect(similarityDistance(zeroes, "f000000000000001")).toBe(5);
    expect(similarityDistance(zeroes, "f000000000000003")).toBe(6);
    expect(similarityDistance("ffffffffffffffff", zeroes)).toBe(64);
    expect(() => similarityDistance(zeroes, "1".repeat(64))).toThrow();
    expect(() => similarityDistance(zeroes, "g".repeat(16))).toThrow();
});
