import { z } from 'zod'

export const projectId = z
  .string()
  .regex(
    /^(?!.*--)[a-zA-Z0-9-]{12}$/,
    'Expected a 12-character Swetrix project ID',
  )
  .describe('Swetrix project ID')

// Dates. The JSON Schema carries one short pattern; whether the date exists
// (no 30 February) is checked here, since zod's own ISO validators emit a long
// leap-year regex into every tool that takes a date.
const DATE_PARTS =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))?)?$/

export function isRealDate(value) {
  const match = DATE_PARTS.exec(value)
  if (!match) return false
  const [, y, mo, d, h = '0', mi = '0', s = '0', oh = '0', om = '0'] = match
  const day = new Date(Date.UTC(+y, +mo - 1, +d))
  return (
    day.getUTCFullYear() === +y &&
    day.getUTCMonth() === +mo - 1 &&
    day.getUTCDate() === +d &&
    +h < 24 && +mi < 60 && +s < 60 && +oh < 24 && +om < 60
  )
}

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.')
  .refine(isRealDate, 'Not a real date.')

export const isoDateTime = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?$/,
    'Use YYYY-MM-DD, or YYYY-MM-DDTHH:MM:SS with optional Z or ±HH:MM.',
  )
  .refine(isRealDate, 'Not a real date or time.')
