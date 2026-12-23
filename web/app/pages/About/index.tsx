import { useTranslation } from 'react-i18next'

import Footer from '~/components/Footer'
import { Text } from '~/ui/Text'

/** Product, resource and legal links, and the source notice. */
const About = () => {
  const { t } = useTranslation('common')

  return (
    <div className='min-h-including-header'>
      <div className='mx-auto w-full max-w-7xl px-4 pt-6 pb-4 sm:px-6 lg:px-8'>
        <Text as='h1' size='3xl' weight='bold' tracking='tight'>
          {t('about.title')}
        </Text>
      </div>
      <Footer />
    </div>
  )
}

export default About
