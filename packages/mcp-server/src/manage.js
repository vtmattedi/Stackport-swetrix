import { z } from 'zod'
import { isoDate, projectId } from './schemas.js'
import { filter } from './stats.js'

const id = (what) =>
  z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, `Expected a ${what}`)
    .describe(what)
const confirm = z
  .literal(true)
  .describe('Set to true to confirm. Ask the user first.')

const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
const destructive = { readOnlyHint: false, destructiveHint: true, idempotentHint: true }

const funnelSteps = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(2048)
      .regex(/^[^,]+$/, 'Saved funnel steps cannot contain commas'),
  )
  .min(2)
  .max(10)

const segmentMetric = z
  .object({
    customEventName: z.string().min(1).max(100),
    metaKey: z.string().max(100).optional(),
    metaValue: z.string().max(100).optional(),
    metricKey: z.string().min(1).max(100),
    metaValueType: z.enum(['string', 'integer', 'float']),
  })
  .strict()

const ok = () => ({ ok: true })

/**
 * Changes to existing project data: annotations, funnels, segments, project
 * settings and error status. Creation tools live in admin.js.
 */
export function registerManageTools(tool, api) {
  // Annotations
  tool(
    'update_annotation',
    'Change the date or text of an annotation. Requires annotations:write.',
    z.strictObject({
      projectId,
      annotationId: id('Annotation ID from list_annotations'),
      date: isoDate,
      text: z.string().trim().min(1).max(120),
    }),
    async ({ projectId, annotationId, date, text }, { signal }) => {
      await api.request('/v1/project/annotation', {
        method: 'PATCH',
        body: { id: annotationId, pid: projectId, date, text },
        signal,
      })
      return ok()
    },
    write,
  )
  tool(
    'delete_annotation',
    'Delete an annotation. Requires annotations:write.',
    z.strictObject({
      projectId,
      annotationId: id('Annotation ID from list_annotations'),
      confirm,
    }),
    async ({ projectId, annotationId }, { signal }) => {
      await api.request(`/v1/project/annotation/${annotationId}/${projectId}`, {
        method: 'DELETE',
        signal,
      })
      return ok()
    },
    destructive,
  )

  // Funnels
  tool(
    'update_funnel',
    'Rename a saved funnel or replace its steps. Requires funnels:write.',
    z.strictObject({
      projectId,
      funnelId: id('Funnel ID from list_funnels'),
      name: z.string().trim().min(1).max(50),
      steps: funnelSteps,
    }),
    async ({ projectId, funnelId, name, steps }, { signal }) => {
      await api.request('/v1/project/funnel', {
        method: 'PATCH',
        body: { id: funnelId, pid: projectId, name, steps },
        signal,
      })
      return ok()
    },
    write,
  )
  tool(
    'delete_funnel',
    'Delete a saved funnel. Requires funnels:write.',
    z.strictObject({
      projectId,
      funnelId: id('Funnel ID from list_funnels'),
      confirm,
    }),
    async ({ projectId, funnelId }, { signal }) => {
      await api.request(`/v1/project/funnel/${funnelId}/${projectId}`, {
        method: 'DELETE',
        signal,
      })
      return ok()
    },
    destructive,
  )

  // Errors
  tool(
    'set_error_status',
    'Mark one or more error groups resolved, or reopen them. Requires errors:write.',
    z.strictObject({
      projectId,
      errorIds: z
        .array(id('Error ID (eid) from list_errors'))
        .min(1)
        .max(100),
      status: z.enum(['resolved', 'active']),
    }),
    async ({ projectId, errorIds, status }, { signal }) => {
      await api.request('/v1/log/error-status', {
        method: 'PATCH',
        body:
          errorIds.length === 1
            ? { pid: projectId, eid: errorIds[0], status }
            : { pid: projectId, eids: JSON.stringify(errorIds), status },
        signal,
      })
      return ok()
    },
    write,
  )

  // Segments (saved dashboard views)
  tool(
    'create_segment',
    'Save a dashboard segment: a named set of filters, optionally with up to 3 custom metrics. Administrators only. Requires projects:write.',
    z.strictObject({
      projectId,
      name: z.string().trim().min(1).max(20),
      type: z.enum(['traffic', 'performance']).default('traffic'),
      filters: z.array(filter).max(100).optional(),
      customEvents: z.array(segmentMetric).max(3).optional(),
    }),
    ({ projectId, ...body }, { signal }) =>
      api.request(`/v1/project/${projectId}/views`, {
        method: 'POST',
        body,
        signal,
      }),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  )
  tool(
    'update_segment',
    'Rename a segment or replace its filters or custom metrics. Administrators only. Requires projects:write.',
    z.strictObject({
      projectId,
      segmentId: id('Segment ID from list_segments'),
      name: z.string().trim().min(1).max(20).optional(),
      filters: z.array(filter).max(100).optional(),
      customEvents: z.array(segmentMetric).max(3).optional(),
    }),
    ({ projectId, segmentId, ...body }, { signal }) =>
      api.request(`/v1/project/${projectId}/views/${segmentId}`, {
        method: 'PATCH',
        body,
        signal,
      }),
    write,
  )
  tool(
    'delete_segment',
    'Delete a saved segment. Administrators only. Requires projects:write.',
    z.strictObject({
      projectId,
      segmentId: id('Segment ID from list_segments'),
      confirm,
    }),
    async ({ projectId, segmentId }, { signal }) => {
      await api.request(`/v1/project/${projectId}/views/${segmentId}`, {
        method: 'DELETE',
        signal,
      })
      return ok()
    },
    destructive,
  )

  // Project settings
  tool(
    'update_project',
    'Change a project’s name, website, allowed origins, bot protection, data collection or public dashboard. Only the fields you pass change. Turning off active stops recording traffic. Administrators only. Requires projects:write.',
    z
      .strictObject({
        projectId,
        name: z.string().trim().min(1).max(50).optional(),
        websiteUrl: z.httpUrl().max(512).nullable().optional(),
        origins: z
          .array(z.string().min(1).max(253))
          .max(300)
          .nullable()
          .optional()
          .describe('Hosts allowed to send data, e.g. example.com. null allows any.'),
        botsProtectionLevel: z.enum(['off', 'basic', 'strict']).optional(),
        active: z
          .boolean()
          .optional()
          .describe('false stops recording new traffic'),
        public: z
          .boolean()
          .optional()
          .describe('true makes the dashboard visible to anyone with the link'),
      })
      .refine(
        ({ projectId: _pid, ...fields }) => Object.keys(fields).length > 0,
        'Pass at least one field to change.',
      ),
    async ({ projectId, ...body }, { signal }) => {
      const project = await api.request(`/v1/project/${projectId}`, {
        method: 'PUT',
        body,
        signal,
      })
      const keep = ['id', 'name', 'websiteUrl', 'origins', 'botsProtectionLevel', 'active', 'public']
      return Object.fromEntries(
        keep.filter((key) => project && Object.hasOwn(project, key)).map((key) => [key, project[key]]),
      )
    },
    write,
  )
}
