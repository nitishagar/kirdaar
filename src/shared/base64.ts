const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function toBase64(input: Uint8Array): string {
  let out = "";
  for (let i = 0; i < input.length; i += 3) {
    const a = input[i];
    const b = i + 1 < input.length ? input[i + 1] : 0;
    const c = i + 2 < input.length ? input[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63];
    out += i + 1 < input.length ? ALPHABET[(n >> 6) & 63] : "=";
    out += i + 2 < input.length ? ALPHABET[n & 63] : "=";
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const n = (ALPHABET.indexOf(clean[i]) << 18) | (ALPHABET.indexOf(clean[i + 1] ?? "A") << 12) | ((ALPHABET.indexOf(clean[i + 2] ?? "A") & 63) << 6) | (ALPHABET.indexOf(clean[i + 3] ?? "A") & 63);
    bytes.push((n >> 16) & 255);
    if (i + 2 < clean.length) bytes.push((n >> 8) & 255);
    if (i + 3 < clean.length) bytes.push(n & 255);
  }
  return Uint8Array.from(bytes);
}
