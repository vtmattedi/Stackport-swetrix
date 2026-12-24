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
  // Insights
  get_goal_stats: ['goals:read'],
  get_goal_chart: ['goals:read'],
  list_goal_sessions: ['goals:read', 'analytics:read', 'events:read', 'errors:read', 'replays:read'],
  list_feature_flags: ['flags:read'],
  get_feature_flag: ['flags:read'],
  get_feature_flag_stats: ['flags:read'],
  get_error: ['errors:read'],
  list_error_sessions: ['errors:read', 'analytics:read'],
  get_seo_status: ['analytics:read'],
  get_seo_branded_traffic: ['analytics:read'],
  get_seo_positions: ['analytics:read'],
  get_search_keywords: ['analytics:read'],
  list_page_properties: ['analytics:read'],
  get_page_property_values: ['analytics:read'],
  get_custom_metrics: ['events:read'],
  list_sessions: ['analytics:read', 'events:read', 'errors:read', 'replays:read'],
  get_session: ['analytics:read', 'events:read', 'errors:read', 'replays:read'],
  list_profiles: ['analytics:read', 'events:read', 'errors:read'],
  get_profile: ['analytics:read', 'events:read', 'errors:read'],
  list_profile_sessions: ['analytics:read', 'events:read', 'errors:read'],
  get_user_journeys: ['analytics:read'],
  list_funnel_sessions: ['funnels:read', 'analytics:read', 'events:read', 'errors:read'],
  get_projects_overview: ['analytics:read', 'projects:read'],
  get_performance_overview: ['analytics:read', 'projects:read'],
  get_bot_stats: ['analytics:read'],
  // Analysis
  compare_breakdown: ['analytics:read'],
  get_conversion_rate: ['analytics:read', 'events:read'],
  detect_anomalies: ['analytics:read'],
  get_error_rate: ['analytics:read', 'errors:read'],
  get_weekly_digest: ['analytics:read', 'errors:read'],
  annotate_deploy: ['annotations:write'],
  // Changes
  update_annotation: ['annotations:write'],
  delete_annotation: ['annotations:write'],
  update_funnel: ['funnels:write'],
  delete_funnel: ['funnels:write'],
  set_error_status: ['errors:write'],
  create_segment: ['projects:write'],
  update_segment: ['projects:write'],
  delete_segment: ['projects:write'],
  update_project: ['projects:write'],
}

/** scopes is null when the API could not say; then everything is offered. */
export function toolAllowed(name, scopes) {
  if (!Array.isArray(scopes)) return true
  // A tool without an entry is a mistake; hide it rather than offer it to everyone.
  const needed = TOOL_SCOPES[name]
  if (!needed) return false
  return needed.every((scope) => scopes.includes(scope))
}
