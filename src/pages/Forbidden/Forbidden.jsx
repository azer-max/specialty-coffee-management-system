import { useLocale } from '../../context/LocaleContext.jsx'
import './Forbidden.css'

export default function Forbidden() {
  const { t } = useLocale()
  return <section className="forbidden"><h1>{t('common.forbidden')}</h1></section>
}
