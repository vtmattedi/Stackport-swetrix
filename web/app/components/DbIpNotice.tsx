import { isSelfhosted } from '~/lib/constants'

/** Attribution required by the IP geolocation database. */
const DbIpNotice = () =>
  isSelfhosted ? (
    <p className='px-4 py-3 text-center text-xs text-gray-500 dark:text-gray-400'>
      <a
        href='https://db-ip.com'
        target='_blank'
        rel='noopener noreferrer'
        className='transition-colors hover:text-gray-700 dark:hover:text-gray-200'
      >
        IP Geolocation by DB-IP
      </a>
    </p>
  ) : null

export default DbIpNotice
