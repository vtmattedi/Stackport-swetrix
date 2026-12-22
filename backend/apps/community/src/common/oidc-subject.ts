import { createHash } from 'crypto'

/** Deterministic application-local user ID for an exact issuer/subject pair. */
export const subjectId = (issuer: string, sub: string) => {
  const bytes = createHash('sha256')
    .update('mw-analytics:subject:v1\0')
    .update(JSON.stringify([issuer, sub]))
    .digest()
    .subarray(0, 16)
  bytes[6] = (bytes[6] & 15) | 128
  bytes[8] = (bytes[8] & 63) | 128
  const s = bytes.toString('hex')
  return [
    s.slice(0, 8),
    s.slice(8, 12),
    s.slice(12, 16),
    s.slice(16, 20),
    s.slice(20),
  ].join('-')
}
