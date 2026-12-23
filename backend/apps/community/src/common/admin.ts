import { clickhouse } from './integrations/clickhouse'
import { subjectId } from './oidc-subject'

const list = (value: string | undefined) =>
  (value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

/** Break-glass administrators from the environment (see MW-OIDC.md). */
const isConfiguredAdmin = (userId: string): boolean => {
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

/**
 * Administrators can create projects, share them and manage groups.
 * An account is an administrator when MW Identity reported mw_role=admin at
 * its last sign-in, or when it is listed in ADMIN_USER_IDS /
 * ADMIN_OIDC_SUBJECTS as a break-glass fallback.
 */
export const isAdminUser = async (
  userId: string | null | undefined,
): Promise<boolean> => {
  if (!userId) return false
  if (isConfiguredAdmin(userId)) return true

  const { data } = await clickhouse
    .query({
      query:
        'SELECT role FROM user_mw_role FINAL WHERE userId = {userId:FixedString(36)} LIMIT 1',
      query_params: { userId },
    })
    .then((resultSet) => resultSet.json<{ role: string }>())

  return data[0]?.role === 'admin'
}
