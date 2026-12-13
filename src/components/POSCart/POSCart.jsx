import { useLocale } from '../../context/LocaleContext.jsx'
import './POSCart.css'

export default function POSCart({ lines, money, onQty, onRemove, orderType, setOrderType }) {
  const { t } = useLocale()
  return (
    <div className="pos-cart">
      <div className="order-type">
        <button type="button" className={orderType === 'DINE_IN' ? 'is-active' : ''} onClick={() => setOrderType('DINE_IN')}>{t('pos.dine')}</button>
        <button type="button" className={orderType === 'TAKEAWAY' ? 'is-active' : ''} onClick={() => setOrderType('TAKEAWAY')}>{t('pos.takeaway')}</button>
      </div>
      {lines.map((line) => (
        <article key={line.key}>
          <div>
            <strong>{line.product.name}</strong>
            <small>{[line.size?.name, ...line.options.map((option) => option.name)].filter(Boolean).join(' · ')}</small>
          </div>
          <div className="qty">
            <button type="button" onClick={() => onQty(line.key, -1)} aria-label="Decrease">−</button>
            <span>{line.quantity}</span>
            <button type="button" onClick={() => onQty(line.key, 1)} aria-label="Increase">+</button>
          </div>
          <strong>{money(line.total)}</strong>
          <button type="button" className="linkish" onClick={() => onRemove(line.key)}>Remove</button>
        </article>
      ))}
    </div>
  )
}
