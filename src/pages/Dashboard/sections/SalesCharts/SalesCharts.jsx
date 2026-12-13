import { Link } from 'react-router-dom'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Coffee } from 'lucide-react'
import { useAuth } from '../../../../context/AuthContext.jsx'
import { useLocale } from '../../../../context/LocaleContext.jsx'
import { dayLabel, money } from '../../../../utils/format.js'
import './SalesCharts.css'

function hourLabel(hour) {
  const value = Number(hour)
  const suffix = value >= 12 ? 'PM' : 'AM'
  const hour12 = value % 12 || 12
  return `${hour12}:00 ${suffix}`
}

export default function SalesCharts({ data, preset, onPreset, onCustom }) {
  const { t, locale } = useLocale()
  const { can } = useAuth()
  const hourly = (data.hourly || []).filter((row) => row.total > 0)
  const series = hourly.length
    ? hourly.map((row) => ({ label: hourLabel(row.hour), total: row.total }))
    : data.salesOverTime.map((row) => ({ label: dayLabel(row.label, locale), total: row.total }))
  const peak = series.reduce((best, row) => (row.total > (best?.total || 0) ? row : best), null)

  return (
    <section className="insight-row">
      <article className="panel analytics-panel">
        <header>
          <h2>{locale === 'ar' ? 'تحليل المبيعات' : 'Sales analytics'}</h2>
          <div className="period-chips">
            {['today', 'week', 'month'].map((item) => (
              <button key={item} type="button" className={preset === item ? 'is-on' : ''} onClick={() => onPreset(item)}>{t(`common.${item}`)}</button>
            ))}
            <input type="date" aria-label={t('common.from')} onChange={(event) => onCustom('from', event.target.value)} />
            {can('reports.view') ? <Link to="/reports">{locale === 'ar' ? 'عرض الكل' : 'See all'}</Link> : null}
          </div>
        </header>
        {series.length ? (
          <div className="chart-body" dir="ltr">
            <ResponsiveContainer>
              <AreaChart data={series} margin={{ top: 28, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#e7b399" stopOpacity="0.55" />
                    <stop offset="100%" stopColor="#e7b399" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <XAxis dataKey="label" tick={{ fill: '#a08b82', fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#a08b82', fontSize: 12 }} axisLine={false} tickLine={false} width={36} />
                <Tooltip formatter={(value) => money(value, locale)} />
                <Area type="monotone" dataKey="total" stroke="#c4785a" strokeWidth={2.5} fill="url(#salesFill)" dot={(props) => {
                  if (!peak || props.payload.label !== peak.label) return null
                  return (
                    <g>
                      <circle cx={props.cx} cy={props.cy} r="5" fill="#c4785a" />
                      <rect x={props.cx - 22} y={props.cy - 32} width="44" height="22" rx="11" fill="#f6d7c8" />
                      <text x={props.cx} y={props.cy - 17} textAnchor="middle" fill="#8a5644" fontSize="12" fontWeight="700">{Math.round(peak.total)}</text>
                    </g>
                  )
                }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="muted">{t('dashboard.noSales')}</p>}
      </article>
      <article className="panel">
        <header>
          <h2>{locale === 'ar' ? 'الأكثر طلباً' : 'Trending coffee'}</h2>
          {can('products.manage') ? <Link to="/products">{locale === 'ar' ? 'عرض الكل' : 'See all'}</Link> : null}
        </header>
        <ul className="trend-list">
          {data.bestSellers.map((item) => (
            <li key={item.name}>
              <span className="cup"><Coffee size={16} /></span>
              <span>
                <strong>{item.name}</strong>
                <small>{money(item.quantity ? item.total / item.quantity : item.total, locale)}</small>
              </span>
              <em>{item.quantity}</em>
            </li>
          ))}
        </ul>
      </article>
    </section>
  )
}
