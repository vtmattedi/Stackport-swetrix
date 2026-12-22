import { useTranslation } from 'react-i18next'

import MattediWorksMark from '~/ui/icons/MattediWorksMark'
import { cn } from '~/utils/generic'

const MwDeploymentNotice = ({ className }: { className?: string }) => {
  const { t } = useTranslation('common')

  return (
    <section className={cn('flex items-start gap-3', className)}>
      <MattediWorksMark className='size-8 shrink-0' />
      <div className='min-w-0 space-y-1'>
        <h3 className='text-sm font-semibold'>
          <a href='https://mattediworks.com' className='hover:underline'>
            {t('footer.mwOperator')}
          </a>
        </h3>
        <p className='text-sm leading-relaxed'>{t('footer.mwChanges')}</p>
        <a
          href='https://github.com/vtmattedi/Stackport-swetrix/tree/feature/oidc'
          className='inline-block text-sm font-medium underline decoration-current/50 underline-offset-4 hover:decoration-current'
        >
          {t('footer.mwSource')}
        </a>
      </div>
    </section>
  )
}

export default MwDeploymentNotice
