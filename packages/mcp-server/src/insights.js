import { z } from 'zod'
import { projectId } from './schemas.js'
import {
  pagination,
  queryParams,
  range,
  rangeSchema,
  timeBucket,
} from './stats.js'

/** An ID that goes into a URL path: letters, digits, dashes and underscores. */
const pathId = (what) =>
  z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, `Expected a ${what}`)
    .describe(what)

const goalId = pathId('Goal ID from list_goals')
const flagId = pathId('Feature flag ID from list_feature_flags')
const errorId = pathId('Error ID (eid) from list_errors')
const sessionId = pathId('Session ID (psid) from list_sessions')
const profileId = z
  .string()
  .min(1)
  .max(256)
  .describe('Profile ID from list_profiles')

/** The v1 endpoints take a period or a from/to pair, but not v2 filters. */
const v1Range = {
  period: range.period,
  from: range.from,
  to: range.to,
  timezone: range.timezone,
}
function v1RangeSchema(fields = {}) {
  return z
    .object({ projectId, ...v1Range, ...fields })
    .strict()
    .refine(
      ({ period, from, to }) =>
        Boolean(from) === Boolean(to) && !(period && from),
      'Use either period or both from and to.',
    )
}
const withDefaultPeriod = ({ period, from, ...rest }) => ({
  ...rest,
  from,
  period: period ?? (from ? undefined : '7d'),
})

/**
 * Read tools beyond the generic reports: goals, feature flags, error detail,
 * search, sessions and profiles, journeys and multi-project overviews.
 */
export function registerInsightTools(tool, api) {
  const v2 = (pid, path, query, signal) =>
    api.request(`/v2/projects/${pid}/${path}`, {
      query: queryParams(query),
      signal,
    })

  // Goals
  tool(
    'get_goal_stats',
    'Get conversions, unique converters and conversion rate for one goal, with the previous period for comparison. Requires goals:read.',
    v1RangeSchema({ goalId }),
    ({ projectId: _pid, goalId, ...query }, { signal }) =>
      api.request(`/v1/goal/${goalId}/stats`, { query: withDefaultPeriod(query), signal }),
  )
  tool(
    'get_goal_chart',
    'Chart one goal’s conversions over time. Requires goals:read.',
    v1RangeSchema({ goalId, timeBucket }),
    ({ projectId: _pid, goalId, ...query }, { signal }) =>
      api.request(`/v1/goal/${goalId}/chart`, { query: withDefaultPeriod(query), signal }),
  )
  tool(
    'list_goal_sessions',
    'List sessions that completed a goal, most recent first. Requires goals, analytics, events, errors and replays (read).',
    v1RangeSchema({
      goalId,
      take: z.int().min(1).max(100).default(25),
      skip: z.int().min(0).max(50_000).default(0),
    }),
    ({ projectId: _pid, goalId, ...query }, { signal }) =>
      api.request(`/v1/goal/${goalId}/sessions`, { query: withDefaultPeriod(query), signal }),
  )

  // Feature flags
  tool(
    'list_feature_flags',
    'List a project’s feature flags with their type, rollout and whether they are enabled. Requires flags:read.',
    z.strictObject({
      projectId,
      search: z.string().trim().min(1).max(100).optional(),
      take: z.int().min(1).max(100).default(25),
      skip: z.int().min(0).max(50_000).default(0),
    }),
    ({ projectId, ...query }, { signal }) =>
      api.request(`/v1/feature-flag/project/${projectId}`, { query, signal }),
  )
  tool(
    'get_feature_flag',
    'Read one feature flag’s settings: rollout percentage, targeting rules and kill switch. Requires flags:read.',
    z.strictObject({ flagId }),
    ({ flagId }, { signal }) =>
      api.request(`/v1/feature-flag/${flagId}`, { signal }),
  )
  tool(
    'get_feature_flag_stats',
    'Count how often a feature flag was evaluated, and how many evaluations returned true and false. Requires flags:read.',
    z
      .object({ flagId, ...v1Range })
      .strict()
      ,
    ({ flagId, ...query }, { signal }) =>
      api.request(`/v1/feature-flag/${flagId}/stats`, { query: withDefaultPeriod(query), signal }),
  )

  // Errors
  tool(
    'get_error',
    'Read one error group: message, stack trace, file and line, first and last seen, affected users and an occurrence chart. Requires errors:read.',
    rangeSchema({ errorId, timeBucket }),
    ({ projectId, errorId, ...query }, { signal }) =>
      v2(projectId, `errors/${errorId}`, query, signal),
  )
  tool(
    'list_error_sessions',
    'List sessions in which an error occurred. Requires errors:read and analytics:read.',
    rangeSchema({ errorId, ...pagination }),
    ({ projectId, errorId, ...query }, { signal }) =>
      v2(projectId, `errors/${errorId}/sessions`, query, signal),
  )

  // Search (Google Search Console)
  tool(
    'get_seo_status',
    'Check whether a Search Console property is connected and syncing. Call this first when SEO reports fail or come back empty.',
    z.strictObject({ projectId }),
    ({ projectId }, { signal }) => v2(projectId, 'seo/status', {}, signal),
  )
  tool(
    'get_seo_branded_traffic',
    'Split search clicks and impressions into branded and non-branded queries. Needs a connected Search Console property.',
    rangeSchema(),
    ({ projectId, ...query }, { signal }) =>
      v2(projectId, 'seo/branded-traffic', query, signal),
  )
  tool(
    'get_seo_positions',
    'Get how search queries are distributed across ranking positions (top 3, 4–10 and so on). Needs a connected Search Console property.',
    rangeSchema(),
    ({ projectId, ...query }, { signal }) =>
      v2(projectId, 'seo/positions', query, signal),
  )
  tool(
    'get_search_keywords',
    'List the search queries that brought visitors, with clicks, impressions, CTR and average position. Narrow to one page or a query substring. Needs a connected Search Console property.',
    v1RangeSchema({
      page: z.string().min(1).max(2048).optional(),
      query: z.string().min(1).max(200).optional(),
    }),
    ({ projectId, ...query }, { signal }) =>
      api.request('/v1/log/keywords', {
        query: { pid: projectId, ...withDefaultPeriod(query) },
        signal,
      }),
  )

  // Pages and custom metrics
  tool(
    'list_page_properties',
    'List the custom page property keys recorded on pageviews (for example author or plan) with counts. Use get_page_property_values for one key.',
    rangeSchema(pagination),
    ({ projectId, ...query }, { signal }) =>
      v2(projectId, 'traffic/page-properties', query, signal),
  )
  tool(
    'get_page_property_values',
    'Get the values of one page property and how many pageviews had each.',
    rangeSchema({ property: z.string().min(1).max(200), timeBucket }),
    ({ projectId, ...query }, { signal }) =>
      v2(projectId, 'traffic/page-properties/metadata', query, signal),
  )
  tool(
    'get_custom_metrics',
    'Aggregate a numeric or text value from custom event metadata, such as the sum of order totals. Up to 3 metrics. Requires events:read.',
    rangeSchema({
      metrics: z
        .array(
          z
            .object({
              customEventName: z.string().min(1).max(100),
              metaKey: z.string().max(100).optional(),
              metaValue: z.string().max(100).optional(),
              metricKey: z
                .string()
                .min(1)
                .max(100)
                .describe('Metadata key whose values are aggregated'),
              metaValueType: z.enum(['string', 'integer', 'float']),
            })
            .strict(),
        )
        .min(1)
        .max(3),
    }),
    ({ projectId, metrics, filters, ...rest }, { signal }) =>
      api.request(`/v2/projects/${projectId}/traffic/custom-metrics`, {
        query: {
          ...rest,
          metrics: JSON.stringify(metrics),
          filters: filters ? JSON.stringify(filters) : undefined,
        },
        signal,
      }),
  )

  // Sessions, profiles and journeys
  tool(
    'list_sessions',
    'List recent sessions with their pages, duration, country, device and referrer. Requires analytics, events, errors and replays (read).',
    rangeSchema({
      ...pagination,
      event_type: z
        .enum(['traffic', 'performance', 'error'])
        .optional()
        .describe('Only sessions with this kind of event'),
    }),
    ({ projectId, ...query }, { signal }) =>
      v2(projectId, 'sessions', query, signal),
  )
  tool(
    'get_session',
    'Read one session step by step: pageviews, custom events and errors in order. Requires analytics, events, errors and replays (read).',
    z.strictObject({ projectId, sessionId, timezone: range.timezone }),
    ({ projectId, sessionId, timezone }, { signal }) =>
      v2(projectId, `sessions/${sessionId}`, { timezone }, signal),
  )
  tool(
    'list_profiles',
    'List visitor profiles (anonymous or identified) with their session and event counts. Requires analytics, events and errors (read).',
    rangeSchema({
      ...pagination,
      profile_type: z.enum(['all', 'anonymous', 'identified']).optional(),
    }),
    ({ projectId, ...query }, { signal }) =>
      v2(projectId, 'profiles', query, signal),
  )
  tool(
    'get_profile',
    'Read one visitor profile: first and last seen, location, device and totals. Requires analytics, events and errors (read).',
    z.strictObject({ projectId, profileId, timezone: range.timezone }),
    ({ projectId, profileId, timezone }, { signal }) =>
      v2(
        projectId,
        `profiles/${encodeURIComponent(profileId)}`,
        { timezone },
        signal,
      ),
  )
  tool(
    'list_profile_sessions',
    'List one visitor profile’s sessions. Requires analytics, events and errors (read).',
    rangeSchema({ profileId, ...pagination }),
    ({ projectId, profileId, ...query }, { signal }) =>
      v2(
        projectId,
        `profiles/${encodeURIComponent(profileId)}/sessions`,
        query,
        signal,
      ),
  )
  tool(
    'get_user_journeys',
    'Find the most common page paths visitors take through the site, as sequences of up to 10 pages. Answers “how do people get from A to B?”.',
    v1RangeSchema({
      steps: z
        .int()
        .min(2)
        .max(10)
        .optional()
        .describe('Pages per journey. Defaults to 5.'),
      journeys: z
        .int()
        .min(5)
        .max(100)
        .optional()
        .describe('How many journeys to return. Defaults to 20.'),
    }),
    ({ projectId, ...query }, { signal }) =>
      api.request('/v1/log/journeys', {
        query: { pid: projectId, ...withDefaultPeriod(query) },
        signal,
      }),
  )
  tool(
    'list_funnel_sessions',
    'List sessions that reached, or dropped off at, one step of a funnel. Supply exactly one of funnelId and steps. Requires funnels, analytics, events and errors (read).',
    rangeSchema({
      funnelId: z.string().min(1).optional(),
      steps: z.array(z.string().min(1)).min(2).max(10).optional(),
      step: z.int().min(1).max(10).describe('1-based funnel step'),
      dropoff: z
        .boolean()
        .optional()
        .describe('true for sessions that left at this step'),
      ...pagination,
    }).refine(
      ({ funnelId, steps }) => Boolean(funnelId) !== Boolean(steps),
      'Provide either funnelId or steps.',
    ),
    ({ projectId, ...query }, { signal }) =>
      v2(projectId, 'funnel/sessions', query, signal),
  )

  // Overviews and bots
  const projectIds = z
    .array(projectId)
    .min(1)
    .max(50)
    .optional()
    .describe('Projects to include. Omit for every project you can access.')
  async function resolveProjectIds(ids, signal) {
    if (ids?.length) return ids
    const { results } = await api.request('/v1/project/directory', {
      query: { take: 50, skip: 0 },
      signal,
    })
    return results.map((project) => project.id)
  }
  tool(
    'get_projects_overview',
    'Headline traffic (visitors, pageviews, bounce rate, session duration) for many projects at once, with the change from the previous period. Use it for “how are all my sites doing?”.',
    z
      .object({ projectIds, ...v1Range })
      .strict()
      ,
    async ({ projectIds, ...query }, { signal }) => {
      const pids = await resolveProjectIds(projectIds, signal)
      if (!pids.length) return {}
      return api.request('/v1/log/birdseye', {
        query: { pids: JSON.stringify(pids), ...withDefaultPeriod(query) },
        signal,
      })
    },
  )
  tool(
    'get_performance_overview',
    'Headline page-load timings for many projects at once, with the change from the previous period.',
    z
      .object({ projectIds, ...v1Range })
      .strict()
      ,
    async ({ projectIds, ...query }, { signal }) => {
      const pids = await resolveProjectIds(projectIds, signal)
      if (!pids.length) return {}
      return api.request('/v1/log/performance/birdseye', {
        query: { pids: JSON.stringify(pids), ...withDefaultPeriod(query) },
        signal,
      })
    },
  )
  tool(
    'get_bot_stats',
    'Show how much traffic was blocked or flagged as bots, and why, over the last 7, 30 or 90 days.',
    z.strictObject({
      projectId,
      period: z.enum(['7d', '30d', '90d']).default('30d'),
    }),
    ({ projectId, period }, { signal }) =>
      api.request('/v1/log/bot-stats', {
        query: { pid: projectId, period },
        signal,
      }),
  )
}
