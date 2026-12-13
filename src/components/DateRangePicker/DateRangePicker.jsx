import { useLocale } from '../../context/LocaleContext.jsx'
import './DateRangePicker.css'

const presets = ['today', 'yesterday', 'week', 'month']

export default function DateRangePicker({ preset, onPreset, onCustom }) {
  const { t } = useLocale()
  return (
    <div className="date-range">
      {presets.map((item) => (
        <button key={item} type="button" className={`chip ${preset === item ? 'is-active' : ''}`} onClick={() => onPreset(item)}>
          {t(`common.${item}`)}
        </button>
      ))}
      <input type="date" aria-label={t('common.from')} onChange={(event) => onCustom('from', event.target.value)} />
      <input type="date" aria-label={t('common.to')} onChange={(event) => onCustom('to', event.target.value)} />
    </div>
  )
}
