// Decode the CBOR needed for WebAuthn attestation and COSE keys, parse authenticator data, convert COSE public keys
// to JWK and verify ES256, RS256 and EdDSA signatures.

import crypto from 'node:crypto';

export interface LockJwk { kty?: string; crv?: string; x?: string; y?: string; n?: string; e?: string }

export const b64u = (b: Buffer): string => b.toString('base64url');
export const unb64u = (v: unknown): Buffer | null => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,8192}$/.test(v) ? Buffer.from(v, 'base64url') : null);

/** CBOR: integers, byte and text strings, arrays, maps, tags and the simple values. No indefinite lengths. */
export function cborDecode(buf: Buffer, at = 0, depth = 0): { value: unknown; end: number } {
  if (depth > 8 || at >= buf.length) throw new Error('bad cbor');
  const head = buf[at]!;
  const major = head >> 5;
  const info = head & 31;
  let p = at + 1;
  let n = info;
  if (info === 24) { n = buf.readUInt8(p); p += 1; }
  else if (info === 25) { n = buf.readUInt16BE(p); p += 2; }
  else if (info === 26) { n = buf.readUInt32BE(p); p += 4; }
  else if (info === 27) { const big = buf.readBigUInt64BE(p); p += 8; if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('bad cbor'); n = Number(big); }
  else if (info > 27) throw new Error('bad cbor');
  if (major === 0) return { value: n, end: p };
  if (major === 1) return { value: -1 - n, end: p };
  if (major === 2 || major === 3) {
    if (p + n > buf.length) throw new Error('bad cbor');
    return { value: major === 2 ? buf.subarray(p, p + n) : buf.toString('utf8', p, p + n), end: p + n };
  }
  if (major === 4) {
    const out: unknown[] = [];
    for (let i = 0; i < n; i += 1) { const r = cborDecode(buf, p, depth + 1); out.push(r.value); p = r.end; }
    return { value: out, end: p };
  }
  if (major === 5) {
    const out = new Map<unknown, unknown>();
    for (let i = 0; i < n; i += 1) { const k = cborDecode(buf, p, depth + 1); const v = cborDecode(buf, k.end, depth + 1); out.set(k.value, v.value); p = v.end; }
    return { value: out, end: p };
  }
  if (major === 6) return cborDecode(buf, p, depth + 1);
  return { value: info === 20 ? false : info === 21 ? true : null, end: p };
}

export interface AuthData { rpIdHash: Buffer; flags: number; counter: number; credentialId?: Buffer; cose?: Map<unknown, unknown> }

export function parseAuthData(buf: Buffer): AuthData | null {
  if (buf.length < 37) return null;
  const out: AuthData = { rpIdHash: buf.subarray(0, 32), flags: buf[32]!, counter: buf.readUInt32BE(33) };
  if (out.flags & 0x40) {
    if (buf.length < 55) return null;
    const len = buf.readUInt16BE(53);
    if (len < 1 || len > 1023 || buf.length < 55 + len + 1) return null;
    out.credentialId = buf.subarray(55, 55 + len);
    try { const key = cborDecode(buf, 55 + len).value; if (key instanceof Map) out.cose = key; } catch { return null; }
    if (!out.cose) return null;
  }
  return out;
}

/** A COSE public key as a JWK node can verify with; null for a key type this does not read. */
export function coseToJwk(cose: Map<unknown, unknown>): { alg: number; jwk: LockJwk } | null {
  const bytes = (k: number): string | null => { const v = cose.get(k); return Buffer.isBuffer(v) && v.length ? b64u(v) : null; };
  const kty = cose.get(1);
  const alg = cose.get(3);
  if (kty === 2 && alg === -7 && cose.get(-1) === 1) { const x = bytes(-2); const y = bytes(-3); return x && y ? { alg, jwk: { kty: 'EC', crv: 'P-256', x, y } } : null; }
  if (kty === 3 && alg === -257) { const n = bytes(-1); const e = bytes(-2); return n && e ? { alg, jwk: { kty: 'RSA', n, e } } : null; }
  if (kty === 1 && alg === -8 && cose.get(-1) === 6) { const x = bytes(-2); return x ? { alg, jwk: { kty: 'OKP', crv: 'Ed25519', x } } : null; }
  return null;
}

export function signatureOk(c: { alg: number; jwk: LockJwk }, data: Buffer, sig: Buffer): boolean {
  try {
    const key = crypto.createPublicKey({ key: c.jwk as crypto.JsonWebKey, format: 'jwk' });
    if (c.alg === -8) return crypto.verify(null, data, key, sig);
    return crypto.verify('sha256', data, c.alg === -7 ? { key, dsaEncoding: 'der' } : key, sig);
  } catch {
    return false;
  }
}
