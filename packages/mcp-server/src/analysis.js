import { createHash } from 'node:crypto'
import { z } from 'zod'
import { projectId } from './schemas.js'
import { dimension, queryParams, range, rangeSchema } from './stats.js'

/**
 * Tools that combine several API calls and do the arithmetic, so an assistant
 * does not have to: period comparisons, conversion and error rates, anomaly
 * detection and a weekly digest.
 */

const metricName = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/)
  .describe('Metric name from get_stats_schema, such as visitors or pageviews')

const isoSeconds = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z'

const round = (value, digits = 1) =>
  Number.isFinite(value) ? Number(value.toFixed(digits)) : null

const pct = (part, whole) => (whole ? round((part * 100) / whole) : null)

/** The window just before [from, to), of the same length. */
export function previousWindow(from, to) {
  const start = Date.parse(from)
  const end = Date.parse(to)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new Error('Could not work out the comparison period. Pass compareFrom and compareTo.')
  }
  const length = end - start + 1000
  return { from: isoSeconds(start - length), to: isoSeconds(start - 1000) }
}

/** Joins two breakdowns by value and ranks rows by how much they moved. */
export function diffRows(current, previous, metric) {
  const before = new Map(previous.map((row) => [JSON.stringify(row.value), row]))
  const seen = new Set()
  const rows = current.map((row) => {
    const key = JSON.stringify(row.value)
    seen.add(key)
    const now = Number(row[metric]) || 0
    const then = before.has(key) ? Number(before.get(key)[metric]) || 0 : 0
    return { value: row.value, current: now, previous: then, change: round(now - then, 2), changePct: then ? round(((now - then) * 100) / then) : null }
  })
  for (const [key, row] of before) {
    if (seen.has(key)) continue
    const then = Number(row[metric]) || 0
    rows.push({ value: row.value, current: 0, previous: then, change: round(-then, 2), changePct: then ? -100 : null })
  }
  return rows.sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
}

/** Points whose value is far from the trailing average of the points before them. */
export function findAnomalies(points, { window = 7, threshold = 3 } = {}) {
  const flagged = []
  for (let i = window; i < points.length; i++) {
    const history = points.slice(i - window, i).map((p) => p.value)
    const mean = history.reduce((sum, v) => sum + v, 0) / window
    const variance = history.reduce((sum, v) => sum + (v - mean) ** 2, 0) / window
    // A floor on the spread stops a flat history from flagging every small wobble.
    const sd = Math.max(Math.sqrt(variance), Math.abs(mean) * 0.05, 1)
    const z = (points[i].value - mean) / sd
    if (Math.abs(z) >= threshold) {
      flagged.push({ timestamp: points[i].timestamp, value: points[i].value, expected: round(mean), zScore: round(z, 2), direction: z > 0 ? 'spike' : 'drop' })
    }
  }
  return flagged
}

const nonEmpty = (list) => (list.length ? list : undefined)

const sumSeries = (rows, metric) =>
  (rows || []).reduce((sum, row) => sum + (Number(row[metric]) || 0), 0)

export function registerAnalysisTools(tool, api) {
  const v2 = (pid, path, query, signal) =>
    api.request(`/v2/projects/${pid}/${path}`, { query: queryParams(query), signal })

  async function compare({ projectId, dataType = 'traffic', dimension, metric, limit = 10, compareFrom, compareTo, ...rangeArgs }, signal) {
    const path = `${dataType}/breakdown`
    const current = await v2(projectId, path, { ...rangeArgs, dimension, metrics: [metric], limit: 100 }, signal)
    const window =
      compareFrom && compareTo
        ? { from: compareFrom, to: compareTo }
        : previousWindow(current.meta.from, current.meta.to)
    const { period: _period, from: _from, to: _to, ...rest } = rangeArgs
    const previous = await v2(projectId, path, { ...rest, ...window, dimension, metrics: [metric], limit: 100 }, signal)
    const rows = diffRows(current.data || [], previous.data || [], metric)
    return {
      metric,
      dimension,
      current: { from: current.meta.from, to: current.meta.to },
      previous: window,
      gainers: rows.filter((row) => row.change > 0).slice(0, limit),
      losers: rows.filter((row) => row.change < 0).slice(0, limit),
      note: 'Each period is limited to its top 100 values; a value outside the top 100 counts as 0.',
    }
  }

  tool(
    'compare_breakdown',
    'Compare one dimension across two periods and list the values that gained or lost the most, for example which pages, referrers or countries changed since last week. The comparison period defaults to the one just before.',
    rangeSchema({
      dataType: z.enum(['traffic', 'performance', 'errors']).optional(),
      dimension,
      metric: metricName,
      limit: z.int().min(1).max(50).optional().describe('Rows per list. Defaults to 10.'),
      compareFrom: range.from.describe('Start of the comparison period. Defaults to the period just before.'),
      compareTo: range.to.describe('End of the comparison period.'),
    }).refine(({ compareFrom, compareTo }) => Boolean(compareFrom) === Boolean(compareTo), 'Provide both compareFrom and compareTo, or neither.'),
    (args, { signal }) => compare(args, signal),
  )

  tool(
    'get_conversion_rate',
    'Share of sessions that fired a custom event or viewed a page, overall or split by one dimension (such as utm_source or device). Rate = converting sessions ÷ all sessions.',
    rangeSchema({
      event: z.string().min(1).max(200).optional().describe('Custom event name that counts as a conversion'),
      page: z.string().min(1).max(2048).optional().describe('Page path that counts as a conversion'),
      dimension: dimension.optional().describe('Split by this dimension. Omit for one overall rate.'),
      limit: z.int().min(1).max(100).optional().describe('Rows when split. Defaults to 20.'),
    }).refine(({ event, page }) => Boolean(event) !== Boolean(page), 'Provide either event or page.'),
    async ({ projectId, event, page, dimension, limit = 20, filters = [], ...rangeArgs }, { signal }) => {
      const target = event
        ? { dimension: 'event', operator: 'is', value: event }
        : { dimension: 'page', operator: 'is', value: page }
      const goal = event ? { event } : { page }
      if (!dimension) {
        // Every session has exactly one device (null included), so summing a
        // device breakdown counts each session once.
        const sessions = async (extra) => {
          const { data } = await v2(projectId, 'traffic/breakdown', { ...rangeArgs, filters: nonEmpty([...filters, ...extra]), dimension: 'device', metrics: ['sessions'], limit: 100 }, signal)
          return sumSeries(data, 'sessions')
        }
        const [converted, total] = await Promise.all([sessions([target]), sessions([])])
        return { ...goal, convertedSessions: converted, sessions: total, conversionRate: pct(converted, total) }
      }
      const breakdown = (extra) =>
        v2(projectId, 'traffic/breakdown', { ...rangeArgs, filters: nonEmpty([...filters, ...extra]), dimension, metrics: ['sessions'], limit: 100 }, signal)
      const [converted, total] = await Promise.all([breakdown([target]), breakdown([])])
      const hits = new Map((converted.data || []).map((row) => [JSON.stringify(row.value), Number(row.sessions) || 0]))
      const rows = (total.data || [])
        .map((row) => {
          const conv = hits.get(JSON.stringify(row.value)) || 0
          return { value: row.value, sessions: Number(row.sessions) || 0, convertedSessions: conv, conversionRate: pct(conv, Number(row.sessions)) }
        })
        .slice(0, limit)
      return { ...goal, dimension, rows }
    },
  )

  tool(
    'detect_anomalies',
    'Find days (or hours) where a metric spiked or dropped compared with the trailing average. Use it for “anything unusual this week?”. Defaults: visitors, 4 weeks, daily, 7-point window, z-score 3.',
    rangeSchema({
      dataType: z.enum(['traffic', 'performance', 'errors']).optional(),
      metric: metricName.optional(),
      timeBucket: z.enum(['hour', 'day']).optional(),
      window: z.int().min(3).max(30).optional().describe('Trailing points to compare against. Defaults to 7.'),
      threshold: z.number().min(1.5).max(6).optional().describe('How many standard deviations count as unusual. Defaults to 3.'),
    }),
    async ({ projectId, dataType = 'traffic', metric, timeBucket = 'day', window = 7, threshold = 3, period, from, to, ...rest }, { signal }) => {
      const name = metric || { traffic: 'visitors', performance: 'load_time', errors: 'occurrences' }[dataType]
      const rangeArgs = from ? { from, to } : { period: period || '4w' }
      const { data, meta } = await v2(projectId, `${dataType}/timeseries`, { ...rest, ...rangeArgs, metrics: [name], timeBucket }, signal)
      const points = (data || []).map((row) => ({ timestamp: row.timestamp, value: Number(row[name]) || 0 }))
      if (points.length <= window) {
        return { metric: name, anomalies: [], note: `Only ${points.length} points in the range; at least ${window + 1} are needed. Widen the range or lower window.` }
      }
      return { metric: name, timeBucket, from: meta?.from, to: meta?.to, points: points.length, anomalies: findAnomalies(points, { window, threshold }) }
    },
  )

  tool(
    'get_error_rate',
    'Errors per 1,000 pageviews, overall or split by page, browser, OS, device or country. Raw error counts mean little without traffic.',
    rangeSchema({
      dimension: z.enum(['page', 'browser', 'os', 'device', 'country']).optional().describe('Split by this dimension. Omit for one overall rate.'),
      limit: z.int().min(1).max(100).optional().describe('Rows when split. Defaults to 20.'),
    }),
    async ({ projectId, dimension, limit = 20, ...rangeArgs }, { signal }) => {
      if (!dimension) {
        const [errors, traffic] = await Promise.all([
          v2(projectId, 'errors/timeseries', { ...rangeArgs, metrics: ['occurrences'], timeBucket: 'day' }, signal),
          v2(projectId, 'traffic/timeseries', { ...rangeArgs, metrics: ['pageviews'], timeBucket: 'day' }, signal),
        ])
        const occurrences = sumSeries(errors.data, 'occurrences')
        const pageviews = sumSeries(traffic.data, 'pageviews')
        return { occurrences, pageviews, errorsPer1000Pageviews: pageviews ? round((occurrences * 1000) / pageviews, 2) : null }
      }
      const [errors, traffic] = await Promise.all([
        v2(projectId, 'errors/breakdown', { ...rangeArgs, dimension, metrics: ['occurrences'], limit: 100 }, signal),
        v2(projectId, 'traffic/breakdown', { ...rangeArgs, dimension, metrics: ['pageviews'], limit: 100 }, signal),
      ])
      const views = new Map((traffic.data || []).map((row) => [JSON.stringify(row.value), Number(row.pageviews) || 0]))
      const rows = (errors.data || [])
        .map((row) => {
          const occurrences = Number(row.occurrences) || 0
          const pageviews = views.get(JSON.stringify(row.value)) || 0
          return { value: row.value, occurrences, pageviews, errorsPer1000Pageviews: pageviews ? round((occurrences * 1000) / pageviews, 2) : null }
        })
        .slice(0, limit)
      return { dimension, rows }
    },
  )

  tool(
    'get_weekly_digest',
    'One-call review of a project: headline traffic against the previous period, the pages and referrers that moved most, error totals, the slowest pages and anything unusual. Defaults to the last 7 days.',
    z.strictObject({
      projectId,
      period: z.enum(['7d', '4w', '3M']).optional().describe('Defaults to 7d.'),
      timezone: range.timezone,
    }),
    async ({ projectId, period = '7d', timezone }, { signal }) => {
      const base = { projectId, period, timezone }
      const settle = (promise) => promise.then((value) => value, (error) => ({ error: error instanceof Error ? error.message : 'Failed' }))
      const [summary, pages, referrers, errors, slowest, anomalies] = await Promise.all([
        settle(v2(projectId, 'traffic/summary', { period, timezone }, signal).then((r) => r.data)),
        settle(compare({ ...base, dimension: 'page', metric: 'visitors', limit: 5 }, signal)),
        settle(compare({ ...base, dimension: 'referrer_name', metric: 'visitors', limit: 5 }, signal)),
        settle(v2(projectId, 'errors/overview', { period, timezone }, signal).then((r) => r.data)),
        settle(v2(projectId, 'performance/breakdown', { period, timezone, dimension: 'page', metrics: ['load_time'], sort: 'load_time:desc', limit: 5 }, signal).then((r) => r.data)),
        settle(
          v2(projectId, 'traffic/timeseries', { period: '4w', timezone, metrics: ['visitors'], timeBucket: 'day' }, signal).then(({ data }) =>
            findAnomalies((data || []).map((row) => ({ timestamp: row.timestamp, value: Number(row.visitors) || 0 }))).slice(-5),
          ),
        ),
      ])
      const strip = (result) => (result && !result.error ? { gainers: result.gainers, losers: result.losers } : result)
      return { period, traffic: summary, topPages: strip(pages), topReferrers: strip(referrers), errors, slowestPages: slowest, unusualDays: anomalies }
    },
  )

  tool(
    'annotate_deploy',
    'Record a deploy or release as a dashboard annotation, so traffic changes can be matched to it. Calling again with the same project, version and date does not create a duplicate. Requires annotations:write.',
    z.strictObject({
      projectId,
      version: z.string().trim().min(1).max(60).describe('Version, tag or commit'),
      note: z.string().trim().max(50).optional(),
      date: z.iso.date().optional().describe('Defaults to today (UTC).'),
    }),
    async ({ projectId, version, note, date }, { signal }) => {
      const day = date || new Date().toISOString().slice(0, 10)
      const text = `Deploy ${version}${note ? `: ${note}` : ''}`.slice(0, 120)
      const idempotencyKey = 'deploy-' + createHash('sha256').update(`${projectId}\n${version}\n${day}`).digest('hex').slice(0, 40)
      const annotation = await api.request('/v1/project/annotation', {
        method: 'POST',
        body: { pid: projectId, date: day, text },
        signal,
        idempotencyKey,
      })
      return { id: annotation?.id, date: annotation?.date ?? day, text: annotation?.text ?? text }
    },
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  )
}

