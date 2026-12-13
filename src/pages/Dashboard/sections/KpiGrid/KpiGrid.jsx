import { Link } from 'react-router-dom'
import { Coffee, ShoppingBag, Users } from 'lucide-react'
import { useAuth } from '../../../../context/AuthContext.jsx'
import { useLocale } from '../../../../context/LocaleContext.jsx'
import { money, signedPercent } from '../../../../utils/format.js'
import './KpiGrid.css'

export default function KpiGrid({ kpis }) {
  const { t, locale } = useLocale()
  const { can } = useAuth()
  const cards = [
    { key: 'orders', label: t('dashboard.orders'), value: kpis.orders.value, href: can('orders.view') ? '/orders' : null, icon: ShoppingBag },
    { key: 'activeEmployees', label: t('dashboard.staff'), value: kpis.activeEmployees.value, href: can('employees.view') ? '/employees' : null, icon: Users },
    { key: 'sales', label: t('dashboard.sales'), value: money(kpis.sales.value, locale), href: can('reports.view') ? '/reports' : null, icon: Coffee },
  ]
  return (
    <section className="dash-kpis">
      {cards.map((card) => {
        const change = kpis[card.key].changePercent
        const Icon = card.icon
        const body = (
          <>
            <header>
              <span className="kpi-icon"><Icon size={16} /></span>
              <strong className="kpi-label">{card.label}</strong>
              {change == null ? <em className="pct">{t('dashboard.live')}</em> : (
                <em className={`pct ${change < 0 ? 'down' : 'up'}`}>{signedPercent(change, locale)}</em>
              )}
            </header>
            <p>{card.value}</p>
            <i className="kpi-line" />
          </>
        )
        return card.href
          ? <Link key={card.key} to={card.href} className="dash-kpi">{body}</Link>
          : <article key={card.key} className="dash-kpi">{body}</article>
      })}
    </section>
  )
}
