import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { sha256Hex, stableStringify } from "../server/src/actions/lib/hash";

// FIPS 180-4 / NIST CAVS 标准向量：sha256Hex 的输出在替换实现前后必须逐字一致。
test("sha256Hex matches the FIPS 180-4 test vectors", () => {
  expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  expect(sha256Hex("a".repeat(1_000_000))).toBe("cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
});

test("sha256Hex hashes UTF-8 text and stays stable for canonical JSON", () => {
  for (const text of ["导演台", "🎬 frame 30", "a\u0000b", "x".repeat(55), "x".repeat(56), "x".repeat(64)]) {
    expect(sha256Hex(text)).toBe(createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex"));
  }
  expect(sha256Hex(stableStringify({ b: 1, a: [2, { d: 3, c: 4 }] }))).toBe(sha256Hex(stableStringify({ a: [2, { c: 4, d: 3 }], b: 1 })));
});
