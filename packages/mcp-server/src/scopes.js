// The scope a credential needs before a tool is offered to it. The API still
// enforces scopes on every call; this only keeps tools a user did not grant
// out of the list, so the assistant does not try them.
export const TOOL_SCOPES = {
  list_projects: ['projects:read'],
  get_project: ['projects:read'],
  list_segments: ['projects:read'],
  list_goals: ['goals:read'],
  list_funnels: ['funnels:read'],
  list_annotations: ['annotations:read'],
  get_stats_schema: ['analytics:read'],
  get_dimension_values: ['analytics:read'],
  get_stats_summary: ['analytics:read'],
  get_stats_timeseries: ['analytics:read'],
  get_stats_breakdown: ['analytics:read'],
  get_live_visitors: ['analytics:read'],
  list_custom_events: ['events:read'],
  get_custom_event_timeseries: ['events:read'],
  get_custom_event_metadata: ['events:read'],
  get_funnel: ['funnels:read', 'analytics:read', 'events:read'],
  list_errors: ['errors:read'],
  create_project: ['projects:write'],
  create_annotation: ['annotations:write'],
  create_funnel: ['funnels:write'],
  list_groups: ['groups:read'],
  create_group: ['groups:write'],
  rename_group: ['groups:write'],
  delete_group: ['groups:write'],
  add_group_member: ['groups:write'],
  set_group_member_role: ['groups:write'],
  remove_group_member: ['groups:write'],
  assign_project_to_group: ['groups:write'],
  unassign_project_from_group: ['groups:write'],
}

/** scopes is null when the API could not say; then everything is offered. */
export function toolAllowed(name, scopes) {
  if (!Array.isArray(scopes)) return true
  return (TOOL_SCOPES[name] || []).every((scope) => scopes.includes(scope))
}
