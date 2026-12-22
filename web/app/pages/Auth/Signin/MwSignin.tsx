import { useTranslation } from 'react-i18next'

import OIDCAuth from '~/components/OIDCAuth'
import MattediWorksMark from '~/ui/icons/MattediWorksMark'
import SwetrixLogo from '~/ui/icons/SwetrixLogo'
import { Switch } from '~/ui/Switch'

interface MwSigninProps {
  remember: boolean
  onRememberChange: (remember: boolean) => void
}

const MwSignin = ({ remember, onRememberChange }: MwSigninProps) => {
  const { t } = useTranslation('common')

  return (
    <main className='relative isolate grid flex-1 place-items-center overflow-hidden px-5 py-12 sm:py-16'>
      <div
        aria-hidden='true'
        className='pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_50%_0%,#ffe8d4_0%,transparent_58%),radial-gradient(ellipse_at_100%_100%,#e0e7ff_0%,transparent_54%)] dark:bg-[radial-gradient(ellipse_at_50%_0%,#352433_0%,transparent_58%),radial-gradient(ellipse_at_100%_100%,#172340_0%,transparent_54%)]'
      />

      <section className='w-full max-w-[27rem] rounded-[1.75rem] border border-slate-200/80 bg-white/95 p-7 shadow-[0_24px_70px_-38px_rgba(15,23,42,0.4)] sm:p-10 dark:border-slate-700/70 dark:bg-slate-900/95 dark:shadow-black/50'>
        <h1 className='sr-only'>
          {t('auth.signin.title')} · MattediWorks · Swetrix{' '}
          {t('common.communityEdition')}
        </h1>

        <div aria-hidden='true' className='mb-8 flex items-center justify-center gap-4 sm:mb-10 sm:gap-5'>
          <span className='grid size-[3.25rem] shrink-0 place-items-center rounded-2xl border border-orange-200/75 bg-orange-50 text-slate-900 dark:border-orange-400/20 dark:bg-orange-400/10 dark:text-white'>
            <MattediWorksMark className='size-8' />
          </span>
          <span className='h-9 w-px shrink-0 bg-slate-200 dark:bg-slate-700' />
          <SwetrixLogo />
        </div>

        <div className='space-y-4'>
          <OIDCAuth remember={remember} variant='primary' className='min-h-12 w-full rounded-xl text-base' />
          <div className='flex justify-center'>
            <Switch
              checked={remember}
              onChange={onRememberChange}
              label={t('auth.common.rememberMe')}
              className='min-h-9'
            />
          </div>
        </div>
      </section>
    </main>
  )
}

export default MwSignin
