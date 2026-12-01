// A short hash of text: FNV-1a over UTF-16 code units, 64 bits as two 32-bit halves (no BigInt), in hex.
// For naming content (the code a session loads, a mod in a save), not for security.
export function hashText(text: string): string {
  let a = 0x811c9dc5,
    b = 0x050c5d1f;

  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ (c + i), 0x01000193) >>> 0;
  }

  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
