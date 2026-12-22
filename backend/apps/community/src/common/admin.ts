import { subjectId } from './oidc-subject'

const list = (value: string | undefined) =>
  (value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

/**
 * Admins can create projects and share them. They are configured by
 * ADMIN_USER_IDS (application-local user IDs) and/or ADMIN_OIDC_SUBJECTS
 * (MW Identity `sub` values, mapped with the configured OIDC_ISSUER).
 */
export const isAdminUser = (userId: string | null | undefined): boolean => {
  if (!userId) return false
  const id = userId.toLowerCase()
  if (list(process.env.ADMIN_USER_IDS).some((it) => it.toLowerCase() === id)) {
    return true
  }
  const issuer = process.env.OIDC_ISSUER
  if (!issuer) return false
  return list(process.env.ADMIN_OIDC_SUBJECTS).some(
    (sub) => subjectId(issuer, sub) === id,
  )
}
