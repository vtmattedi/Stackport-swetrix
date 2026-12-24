import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import Button from '~/ui/Button'
import { Text } from '~/ui/Text'

interface Connection {
  id: string
  clientName: string
  scopes: string[]
  restriction: { type: 'all' | 'group' | 'projects' }
  connected: string
  lastRefreshed: string
}

/** Apps connected over OAuth (for example an AI assistant), with a way to disconnect them. */
export default function ConnectedApps() {
  const { t, i18n } = useTranslation('common')
  const [connections, setConnections] = useState<Connection[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const response = await fetch('/api/oauth-connections', { cache: 'no-store' })
    setConnections(response.ok ? await response.json() : [])
  }, [])

  useEffect(() => {
    load().catch(() => setConnections([]))
  }, [load])

  const disconnect = async (connection: Connection) => {
    if (!window.confirm(t('oauth.connections.confirm', { app: connection.clientName }))) return
    setBusy(connection.id)
    try {
      const response = await fetch('/api/oauth-connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: connection.id }),
      })
      if (!response.ok) throw new Error()
      toast.success(t('oauth.connections.disconnected'))
      await load()
    } catch {
      toast.error(t('apiNotifications.somethingWentWrong'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section id='connected-apps' className='[&+&]:mt-8'>
      <Text as='h3' size='lg' weight='bold'>
        {t('oauth.connections.title')}
      </Text>
      <p className='mt-1 text-sm text-gray-600 dark:text-gray-300'>
        {t('oauth.connections.desc')}
      </p>
      <div className='mt-3 divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-slate-800 dark:border-slate-800'>
        {connections === null ? (
          <p className='p-3 text-sm text-gray-500'>{t('common.loading')}</p>
        ) : connections.length === 0 ? (
          <p className='p-3 text-sm text-gray-500'>{t('oauth.connections.none')}</p>
        ) : (
          connections.map((connection) => (
            <div key={connection.id} className='flex items-center justify-between gap-3 p-3'>
              <div className='min-w-0'>
                <p className='truncate text-sm font-medium text-gray-900 dark:text-gray-50'>
                  {connection.clientName}
                </p>
                <p className='text-xs text-gray-500 dark:text-gray-400'>
                  {t(`oauth.connections.restriction.${connection.restriction.type}`)} ·{' '}
                  {t('oauth.connections.since', {
                    date: new Date(connection.connected).toLocaleDateString(i18n.language),
                  })}
                </p>
                <p className='text-xs text-gray-500 dark:text-gray-400'>
                  {connection.scopes.join(', ')}
                </p>
              </div>
              <Button
                size='sm'
                variant='secondary'
                disabled={busy === connection.id}
                onClick={() => disconnect(connection)}
              >
                {t('oauth.connections.disconnect')}
              </Button>
            </div>
          ))
        )}
      </div>
    </section>
  )
}
