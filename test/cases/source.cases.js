// Source layer (L0) checks, shared by test/unit and test/dist. Expected values are hand-written from the rules in
// src/source.js and the matrix rows M-01 (BOM), M-02 (line endings) and M-03 (suspicious characters).

import assert from 'node:assert/strict'

/** @typedef {typeof import('../../src/source.js')} Api */

/**
 * @param {Pick<Api, 'decode' | 'pointAt' | 'encode' | 'isSuspicious'>} api
 * @param {(name: string, fn: () => void) => unknown} test
 */
export function sourceSuite(api, test) {
  const { decode, pointAt, encode, isSuspicious } = api

  test('source: M-01 a BOM is stripped and remembered; encode restores it', () => {
    const s = decode('\uFEFF# T\n')
    assert.equal(s.text, '# T\n')
    assert.equal(s.bom, true)
    assert.equal(encode(s), '\uFEFF# T\n')
    assert.equal(encode(s, '# U\n'), '\uFEFF# U\n')
    const plain = decode('# T\n')
    assert.equal(plain.bom, false)
    assert.equal(encode(plain), '# T\n')
  })

  test('source: M-01 a BOM in bytes is stripped too', () => {
    const s = decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x23, 0x20, 0x54]))
    assert.equal(s.text, '# T')
    assert.equal(s.bom, true)
    assert.deepEqual(s.issues, [])
  })

  test('source: a U+FEFF after the first character is not a BOM but suspicious', () => {
    const s = decode('a\uFEFFb')
    assert.equal(s.bom, false)
    assert.equal(s.text, 'a\uFEFFb')
    assert.deepEqual(s.suspicious, [{ offset: 1, codePoint: 0xfeff }])
  })

  test('source: M-02 dominant line ending', () => {
    assert.equal(decode('a\nb\n').eol, '\n')
    assert.equal(decode('a\r\nb\r\n').eol, '\r\n')
    assert.equal(decode('a\rb\r').eol, '\r')
    assert.equal(decode('no line ending').eol, '\n')
    assert.equal(decode('a\r\nb\r\nc\n').eol, '\r\n')
    assert.equal(decode('a\nb\nc\r\n').eol, '\n')
    // Ties: LF beats CRLF and CR; CRLF beats CR.
    assert.equal(decode('a\nb\r\n').eol, '\n')
    assert.equal(decode('a\nb\r').eol, '\n')
    assert.equal(decode('a\r\nb\r').eol, '\r\n')
    assert.equal(decode('a\rb\rc\r\nd\n').eol, '\r')
  })

  test('source: line starts for LF, CRLF and lone CR', () => {
    assert.deepEqual(decode('').lineStarts, [0])
    assert.deepEqual(decode('ab').lineStarts, [0])
    assert.deepEqual(decode('ab\ncd\n').lineStarts, [0, 3, 6])
    assert.deepEqual(decode('ab\r\ncd').lineStarts, [0, 4])
    assert.deepEqual(decode('a\rb\r\n\nc').lineStarts, [0, 2, 5, 6])
  })

  test('source: pointAt maps offsets to 1-based line and column', () => {
    const s = decode('ab\r\ncd\n\nef')
    assert.deepEqual(pointAt(s, 0), { line: 1, column: 1, offset: 0 })
    assert.deepEqual(pointAt(s, 2), { line: 1, column: 3, offset: 2 })
    assert.deepEqual(pointAt(s, 3), { line: 1, column: 4, offset: 3 }) // the LF of the CRLF pair
    assert.deepEqual(pointAt(s, 4), { line: 2, column: 1, offset: 4 })
    assert.deepEqual(pointAt(s, 7), { line: 3, column: 1, offset: 7 })
    assert.deepEqual(pointAt(s, 8), { line: 4, column: 1, offset: 8 })
    assert.deepEqual(pointAt(s, 10), { line: 4, column: 3, offset: 10 })
    assert.deepEqual(pointAt(s, 99), { line: 4, column: 3, offset: 10 })
    assert.deepEqual(pointAt(s, -5), { line: 1, column: 1, offset: 0 })
  })

  test('source: columns count UTF-16 code units, as parser positions do', () => {
    const s = decode('😀x')
    assert.deepEqual(pointAt(s, 2), { line: 1, column: 3, offset: 2 })
  })

  test('source: invalid UTF-8 bytes are replaced and reported at their offset', () => {
    // "a", a lone continuation byte, "b", a truncated 2-byte sequence at the end.
    const s = decode(new Uint8Array([0x61, 0x80, 0x62, 0xc3]))
    assert.equal(s.text, 'a\uFFFDb\uFFFD')
    assert.deepEqual(s.issues, [
      { code: 'invalid-utf8', offset: 1 },
      { code: 'invalid-utf8', offset: 3 },
    ])
  })

  test('source: a U+FFFD already in the text is reported too', () => {
    assert.deepEqual(decode('x\uFFFD').issues, [{ code: 'invalid-utf8', offset: 1 }])
  })

  test('source: M-03 suspicious characters are listed with their offsets', () => {
    const s = decode('**Type:**\u00A0`a`\n`b\u200Bc` \u202Ex\t\u0007')
    assert.deepEqual(s.suspicious, [
      { offset: 9, codePoint: 0x00a0 },
      { offset: 16, codePoint: 0x200b },
      { offset: 20, codePoint: 0x202e },
      { offset: 23, codePoint: 0x0007 },
    ])
    assert.deepEqual(decode('plain `text`, tabs\tand é ü 😀\n').suspicious, [])
  })

  test('source: isSuspicious, range boundaries', () => {
    const yes = [0x00, 0x08, 0x0b, 0x0c, 0x0e, 0x1f, 0x7f, 0x9f, 0xa0, 0xad, 0x180e, 0x2000, 0x200f, 0x2028, 0x202f,
      0x205f, 0x206f, 0x3000, 0xfeff]
    const no = [0x09, 0x0a, 0x0d, 0x20, 0x7e, 0xa1, 0xac, 0xae, 0x1fff, 0x2010, 0x2027, 0x2030, 0x205e, 0x2070,
      0x2fff, 0x3001, 0xfefe, 0xff00]
    assert.deepEqual(yes.filter((cp) => !isSuspicious(cp)), [])
    assert.deepEqual(no.filter((cp) => isSuspicious(cp)), [])
  })
}
