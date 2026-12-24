import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Form, useNavigation } from 'react-router'
import { ShieldCheckIcon, WarningIcon } from '@phosphor-icons/react'

import { cn } from '~/utils/generic'

export interface ConsentRequest {
  client: { name: string; redirectHost: string }
  requestedScopes: string[]
  availableScopes: string[]
  presets: { id: 'read' | 'write' | 'manage'; scopes: string[] }[]
  isAdmin: boolean
  projects: { id: string; name: string }[]
  groups: { id: string; name: string; projectCount: number }[]
}

type LoaderResult =
  | { consent: ConsentRequest }
  | { error: 'invalid' | 'expired' | 'failed' }

type Restriction = 'all' | 'group' | 'projects'

const ACCOUNT_WIDE = ['projects:write', 'groups:write']

const Message = ({ title, text }: { title: string; text: string }) => (
  <main className='flex min-h-svh items-center justify-center bg-gray-50 p-4 dark:bg-slate-950'>
    <div className='w-full max-w-md rounded-xl border border-gray-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900'>
      <h1 className='text-lg font-semibold text-gray-900 dark:text-gray-50'>{title}</h1>
      <p className='mt-2 text-sm text-gray-600 dark:text-gray-300'>{text}</p>
    </div>
  </main>
)

/**
 * Consent for a connected app. The default view is three permission levels;
 * "Customise" shows each permission. Where the app may look (all projects, a
 * group, chosen projects) is always visible.
 */
export default function OAuthConsent({ data }: { data: LoaderResult }) {
  const { t } = useTranslation('common')
  const navigation = useNavigation()
  const consent = 'consent' in data ? data.consent : null

  const defaults = useMemo(
    () => new Set(consent?.presets.find((p) => p.id === 'read')?.scopes ?? []),
    [consent],
  )
  const [scopes, setScopes] = useState<Set<string>>(defaults)
  const [customise, setCustomise] = useState(false)
  const [restriction, setRestriction] = useState<Restriction>('all')
  const [groupId, setGroupId] = useState('')
  const [projectIds, setProjectIds] = useState<Set<string>>(new Set())

  if (!consent) {
    const key = 'error' in data ? data.error : 'failed'
    return (
      <Message
        title={t(`oauth.error.${key}.title`)}
        text={t(`oauth.error.${key}.text`)}
      />
    )
  }

  const busy = navigation.state !== 'idle'
  const wantsAccountWide = ACCOUNT_WIDE.some((scope) => scopes.has(scope))
  const effectiveRestriction: Restriction = wantsAccountWide ? 'all' : restriction

  const toggle = (list: string[], on: boolean) =>
    setScopes((current) => {
      const next = new Set(current)
      list.forEach((scope) => (on ? next.add(scope) : next.delete(scope)))
      // Writing needs reading, as on API keys.
      list.forEach((scope) => {
        if (on && scope.endsWith(':write')) next.add(scope.replace(':write', ':read'))
      })
      return next
    })

  const valid =
    scopes.size > 0 &&
    (effectiveRestriction !== 'group' || groupId) &&
    (effectiveRestriction !== 'projects' || projectIds.size > 0)

  const available = consent.availableScopes
  const grouped = Array.from(new Set(available.map((s) => s.split(':')[0])))

  return (
    <main className='flex min-h-svh items-center justify-center bg-gray-50 p-4 dark:bg-slate-950'>
      <Form
        method='post'
        className='w-full max-w-lg rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900'
      >
        <div className='flex items-start gap-3'>
          <ShieldCheckIcon className='mt-0.5 size-7 shrink-0 text-indigo-500' weight='duotone' />
          <div>
            <h1 className='text-lg font-semibold text-gray-900 dark:text-gray-50'>
              {t('oauth.title', { app: consent.client.name })}
            </h1>
            <p className='mt-1 text-sm text-gray-600 dark:text-gray-300'>
              {t('oauth.from', { host: consent.client.redirectHost })}
            </p>
          </div>
        </div>

        <fieldset className='mt-5'>
          <legend className='text-sm font-semibold text-gray-900 dark:text-gray-50'>
            {t('oauth.permissions')}
          </legend>
          <div className='mt-2 space-y-2'>
            {consent.presets.map((preset) => {
              const checked = preset.scopes.every((scope) => scopes.has(scope))
              return (
                <label
                  key={preset.id}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-lg border p-3',
                    checked
                      ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30'
                      : 'border-gray-200 dark:border-slate-700',
                  )}
                >
                  <input
                    type='checkbox'
                    className='mt-1'
                    checked={checked}
                    onChange={(event) => toggle(preset.scopes, event.target.checked)}
                  />
                  <span>
                    <span className='block text-sm font-medium text-gray-900 dark:text-gray-50'>
                      {t(`oauth.preset.${preset.id}.title`)}
                    </span>
                    <span className='block text-sm text-gray-600 dark:text-gray-300'>
                      {t(`oauth.preset.${preset.id}.desc`)}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>

          <button
            type='button'
            className='mt-2 text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400'
            onClick={() => setCustomise((value) => !value)}
            aria-expanded={customise}
          >
            {customise ? t('oauth.hideCustomise') : t('oauth.customise')}
          </button>

          {customise ? (
            <div className='mt-2 grid grid-cols-1 gap-x-4 gap-y-1 rounded-lg border border-gray-200 p-3 sm:grid-cols-2 dark:border-slate-700'>
              {grouped.map((area) => (
                <div key={area} className='py-1'>
                  <p className='text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400'>
                    {t(`oauth.area.${area}`)}
                  </p>
                  {available
                    .filter((scope) => scope.startsWith(`${area}:`))
                    .sort((a, b) => b.localeCompare(a))
                    .map((scope) => (
                      <label key={scope} className='flex items-center gap-2 text-sm text-gray-800 dark:text-gray-100'>
                        <input
                          type='checkbox'
                          checked={scopes.has(scope)}
                          onChange={(event) => toggle([scope], event.target.checked)}
                        />
                        {t(scope.endsWith(':write') ? 'oauth.write' : 'oauth.read')}
                      </label>
                    ))}
                </div>
              ))}
            </div>
          ) : null}

          {Array.from(scopes).map((scope) => (
            <input key={scope} type='hidden' name='scopes' value={scope} />
          ))}
        </fieldset>

        <fieldset className='mt-5'>
          <legend className='text-sm font-semibold text-gray-900 dark:text-gray-50'>
            {t('oauth.access')}
          </legend>
          <div className='mt-2 space-y-2 text-sm text-gray-800 dark:text-gray-100'>
            <label className='flex items-center gap-2'>
              <input
                type='radio'
                name='restriction'
                value='all'
                checked={effectiveRestriction === 'all'}
                onChange={() => setRestriction('all')}
              />
              {t('oauth.accessAll')}
            </label>
            <label className={cn('flex items-center gap-2', wantsAccountWide && 'opacity-50')}>
              <input
                type='radio'
                name='restriction'
                value='group'
                disabled={wantsAccountWide || consent.groups.length === 0}
                checked={effectiveRestriction === 'group'}
                onChange={() => setRestriction('group')}
              />
              {t('oauth.accessGroup')}
              {effectiveRestriction === 'group' ? (
                <select
                  name='groupId'
                  value={groupId}
                  onChange={(event) => setGroupId(event.target.value)}
                  className='ml-1 rounded-md border border-gray-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-800'
                >
                  <option value=''>{t('oauth.chooseGroup')}</option>
                  {consent.groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name} ({group.projectCount})
                    </option>
                  ))}
                </select>
              ) : null}
            </label>
            <label className={cn('flex items-center gap-2', wantsAccountWide && 'opacity-50')}>
              <input
                type='radio'
                name='restriction'
                value='projects'
                disabled={wantsAccountWide}
                checked={effectiveRestriction === 'projects'}
                onChange={() => setRestriction('projects')}
              />
              {t('oauth.accessProjects')}
            </label>
            {effectiveRestriction === 'projects' ? (
              <div className='max-h-40 overflow-y-auto rounded-lg border border-gray-200 p-2 dark:border-slate-700'>
                {consent.projects.map((project) => (
                  <label key={project.id} className='flex items-center gap-2 py-0.5'>
                    <input
                      type='checkbox'
                      name='projectIds'
                      value={project.id}
                      checked={projectIds.has(project.id)}
                      onChange={(event) =>
                        setProjectIds((current) => {
                          const next = new Set(current)
                          if (event.target.checked) next.add(project.id)
                          else next.delete(project.id)
                          return next
                        })
                      }
                    />
                    {project.name}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
          {wantsAccountWide ? (
            <p className='mt-2 flex items-start gap-1.5 text-sm text-amber-700 dark:text-amber-400'>
              <WarningIcon className='mt-0.5 size-4 shrink-0' />
              {t('oauth.accountWide')}
            </p>
          ) : null}
        </fieldset>

        <p className='mt-5 text-xs text-gray-500 dark:text-gray-400'>{t('oauth.revokeHint')}</p>

        <div className='mt-4 flex justify-end gap-2'>
          <button
            type='submit'
            name='decision'
            value='deny'
            disabled={busy}
            className='rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-100 disabled:opacity-50 dark:border-slate-700 dark:text-gray-100 dark:hover:bg-slate-800'
          >
            {t('oauth.deny')}
          </button>
          <button
            type='submit'
            name='decision'
            value='approve'
            disabled={busy || !valid}
            className='rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-gray-200'
          >
            {t('oauth.allow')}
          </button>
        </div>
      </Form>
    </main>
  )
}
