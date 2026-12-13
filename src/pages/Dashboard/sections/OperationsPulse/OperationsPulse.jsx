import { Link } from 'react-router-dom'
import { Coffee } from 'lucide-react'
import { useAuth } from '../../../../context/AuthContext.jsx'
import { useLocale } from '../../../../context/LocaleContext.jsx'
import { dateTime, money } from '../../../../utils/format.js'
import './OperationsPulse.css'

export default function OperationsPulse({ data }) {
  const { locale } = useLocale()
  const { can } = useAuth()
  return (
    <section className="recent-panel">
      <header>
        <h2>{locale === 'ar' ? 'أحدث الطلبات' : 'Recent orders'}</h2>
        {can('orders.view') ? <Link to="/orders">{locale === 'ar' ? 'عرض الكل' : 'See all'}</Link> : null}
      </header>
      <div className="recent-table">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>{locale === 'ar' ? 'الصنف' : 'Items'}</th>
              <th>{locale === 'ar' ? 'الوقت' : 'Date & time'}</th>
              <th>{locale === 'ar' ? 'الفرع' : 'Branch'}</th>
              <th>{locale === 'ar' ? 'السعر' : 'Price'}</th>
              <th>{locale === 'ar' ? 'الدفع' : 'Payment'}</th>
            </tr>
          </thead>
          <tbody>
            {data.recentOrders.map((order, index) => (
              <tr key={order.id}>
                <td>{String(index + 1).padStart(2, '0')}</td>
                <td>
                  {can('orders.view') ? (
                    <Link to="/orders" className="item-cell">
                      <span className="cup"><Coffee size={15} /></span>
                      <span>
                        <strong>{order.item || order.number}</strong>
                        <small>{order.number}</small>
                      </span>
                    </Link>
                  ) : (
                    <span className="item-cell">
                      <span className="cup"><Coffee size={15} /></span>
                      <span>
                        <strong>{order.item || order.number}</strong>
                        <small>{order.number}</small>
                      </span>
                    </span>
                  )}
                </td>
                <td>{dateTime(order.createdAt, locale)}</td>
                <td>{order.branch}</td>
                <td>{money(order.total, locale)}</td>
                <td>{order.payment || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
