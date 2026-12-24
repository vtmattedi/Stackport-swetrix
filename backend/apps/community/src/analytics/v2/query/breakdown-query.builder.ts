import { UnprocessableEntityException } from '@nestjs/common'

import { getCaptchaColumnExpression } from '../../analytics.service'
import {
  captchaExtraWhere,
  V2DataType,
  V2DimensionDef,
  V2MetricCtx,
  V2MetricDef,
} from '../registry'

export interface BreakdownSort {
  field: string
  direction: 'asc' | 'desc'
}

export interface BreakdownQueryOptions {
  dataType: V2DataType
  dimension: V2DimensionDef
  metrics: V2MetricDef[]
  subQuery: string
  ctx: V2MetricCtx
  sort: BreakdownSort
}

export const parseSortParam = (
  sort: string | undefined,
  dimension: V2DimensionDef,
  metrics: V2MetricDef[],
): BreakdownSort => {
  if (!sort) {
    return { field: metrics[0].api, direction: 'desc' }
  }

  const [field, direction = 'desc'] = sort.split(':')

  if (direction !== 'asc' && direction !== 'desc') {
    throw new UnprocessableEntityException(
      `Invalid sort direction '${direction}'; use 'asc' or 'desc'`,
    )
  }

  const sortable = ['value', ...metrics.map((metric) => metric.api)]

  if (!sortable.includes(field)) {
    throw new UnprocessableEntityException(
      `Cannot sort '${dimension.api}' breakdown by '${field}'. Sortable fields: ${sortable.join(', ')}`,
    )
  }

  return { field, direction }
}

/**
 * Session-level metrics on a breakdown. Each event row is joined to its session
 * (sid, or psid for older events): how many pageviews the session had in the
 * range, and how long it lasted according to the sessions table, which is what
 * the summary uses. The join is one row per session, so row-based metrics in the
 * same query are unchanged.
 */
const SESSION_BREAKDOWN_SQL: Record<string, string> = {
  bounce_rate:
    'ifNotFinite(round(100 * uniqExactIf(__s, __pv = 1) / uniqExact(__s), 1), 0)',
  session_duration:
    'ifNotFinite(round(arrayAvg(arrayMap(t -> tupleElement(t, 2), groupUniqArray((__s, __dur)))), 0), 0)',
}

export const supportsSessionBreakdown = (metric: V2MetricDef): boolean =>
  Object.hasOwn(SESSION_BREAKDOWN_SQL, metric.api)

const sessionJoinFrom = (inner: string): string => `
    FROM (SELECT *, ifNull(sid, psid) AS __s ${inner}) AS __e
    LEFT JOIN (
      SELECT ifNull(sid, psid) AS __s, count() AS __pv
      FROM events
      WHERE pid = {pid:FixedString(12)} AND type = 'pageview'
        AND created BETWEEN {groupFrom:String} AND {groupTo:String}
      GROUP BY __s
    ) AS __pageviews USING (__s)
    LEFT JOIN (
      SELECT sid AS __s, dateDiff('second', min(firstSeen), max(lastSeen)) AS __dur
      FROM sessions
      WHERE pid = {pid:FixedString(12)}
      GROUP BY __s
    ) AS __durations USING (__s)`

export const buildBreakdownQuery = (opts: BreakdownQueryOptions): string => {
  const { dataType, dimension, metrics, subQuery, ctx, sort } = opts

  const dimensionSql =
    dataType === 'captcha'
      ? getCaptchaColumnExpression(dimension.column)
      : dimension.column

  const dimensionCols = [
    `${dimensionSql} AS value`,
    ...(dimension.extraFields ?? []).map(
      (field) => `${field.column} AS ${field.api}`,
    ),
  ]

  const sessionJoin =
    dataType === 'traffic' && metrics.some(supportsSessionBreakdown)

  const metricCols = metrics.map((metric) => {
    const expr = sessionJoin && supportsSessionBreakdown(metric)
      ? SESSION_BREAKDOWN_SQL[metric.api]
      : metric.sqlExpr(ctx)

    if (!expr) {
      throw new UnprocessableEntityException(
        `The '${metric.api}' metric is not supported on breakdowns. Request it on the timeseries or summary endpoint instead`,
      )
    }

    return `${expr} AS ${metric.api}`
  })

  const groupBy = ['value', ...(dimension.extraFields ?? []).map((f) => f.api)]

  const whereParts: string[] = []

  if (dimension.excludeNull) {
    whereParts.push(`AND ${dimension.column} IS NOT NULL`)
  }

  if (dataType === 'captcha') {
    const guard = captchaExtraWhere(dimension)
    if (guard) {
      whereParts.push(guard)
    }
  }

  return `
    SELECT
      ${[...dimensionCols, ...metricCols].join(',\n      ')},
      count() OVER () AS __total
    ${sessionJoin ? sessionJoinFrom(`${subQuery} ${whereParts.join(' ')}`) : `${subQuery}
    ${whereParts.join(' ')}`}
    GROUP BY ${groupBy.join(', ')}
    ORDER BY ${sort.field} ${sort.direction}${dimension.api === 'outbound_link' && sort.field !== 'value' ? ', value ASC' : ''}
    LIMIT {v2_limit:UInt32} OFFSET {v2_offset:UInt32}
  `
}
