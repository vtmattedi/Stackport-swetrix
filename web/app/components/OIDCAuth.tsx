import cx from 'clsx'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import AuthLastUsedBadge from '~/components/AuthLastUsedBadge'
import { SSOAuthorizationError, useAuthProxy } from '~/hooks/useAuthProxy'
import Button, { type ButtonProps } from '~/ui/Button'
import MattediWorksMark from '~/ui/icons/MattediWorksMark'

interface OIDCAuthProps {
  remember: boolean
  className?: string
  disabled?: boolean
  lastUsed?: boolean
  variant?: ButtonProps['variant']
}

const OIDCAuth = ({
  remember,
  className,
  disabled,
  lastUsed,
  variant = 'secondary',
}: OIDCAuthProps) => {
  const { t } = useTranslation()
  const { generateSSOAuthURL } = useAuthProxy()
  const [loading, setLoading] = useState(false)

  const signIn = async () => {
    setLoading(true)
    try {
      const { auth_url } = await generateSSOAuthURL(
        'openid-connect',
        undefined,
        remember,
      )
      const url = new URL(auth_url)
      if (url.protocol !== 'https:' || url.username || url.password) {
        throw new Error('Invalid MW Identity authorization URL')
      }
      window.location.assign(url.href)
    } catch (error) {
      toast.error(
        t(
          error instanceof SSOAuthorizationError && error.status === 429
            ? 'apiNotifications.rateLimitHit'
            : 'apiNotifications.socialisationAuthGenericError',
        ),
      )
      setLoading(false)
    }
  }

  return (
    <Button
      variant={variant}
      className={cx(className, 'relative flex items-center justify-center')}
      onClick={signIn}
      disabled={disabled || loading}
    >
      <MattediWorksMark className='mr-2 size-5 shrink-0' />
      <span className='font-bold'>Login with MattediWorks</span>
      {lastUsed ? (
        <AuthLastUsedBadge className='pointer-events-none absolute -top-2 right-2' />
      ) : null}
    </Button>
  )
}

export default OIDCAuth
