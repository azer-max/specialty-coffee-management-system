import { useState } from 'react'
import Modal from '../Modal/Modal.jsx'
import Button from '../Button/Button.jsx'
import FormField from '../FormField/FormField.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLocale } from '../../context/LocaleContext.jsx'
import './CheckoutModal.css'

const methods = [
  ['CASH', 'Cash'],
  ['CARD', 'Card'],
  ['INSTAPAY', 'InstaPay'],
  ['OTHER', 'Other'],
]

export default function CheckoutModal({ open, totals, onClose, onConfirm, busy }) {
  const { can, settings } = useAuth()
  const { t } = useLocale()
  const enabled = settings?.paymentMethods || ['CASH', 'CARD', 'INSTAPAY', 'OTHER']
  const [method, setMethod] = useState('CASH')
  const [tendered, setTendered] = useState('')
  const [reference, setReference] = useState('')
  const [otherLabel, setOtherLabel] = useState('')
  const [discount, setDiscount] = useState('0')
  const [customerName, setCustomerName] = useState('')

  return (
    <Modal open={open} title={t('pos.checkout')} onClose={onClose}>
      <p className="checkout-total">{t('pos.subtotal')}: {totals.label}</p>
      {can('pos.discount') ? (
        <FormField label={t('pos.discount')} hint={`Up to ${settings?.maxDiscountPercent || 0}%`}>
          <input inputMode="decimal" value={discount} onChange={(event) => setDiscount(event.target.value)} />
        </FormField>
      ) : null}
      <div className="pay-methods">
        {methods.filter(([key]) => enabled.includes(key)).map(([key, label]) => (
          <button type="button" key={key} className={method === key ? 'is-active' : ''} onClick={() => setMethod(key)}>{label}</button>
        ))}
      </div>
      {method === 'CASH' ? <FormField label={t('pos.cash')}><input inputMode="decimal" value={tendered} onChange={(event) => setTendered(event.target.value)} /></FormField> : null}
      {method === 'INSTAPAY' ? <FormField label={t('pos.reference')} hint={t('pos.instapayNote')}><input value={reference} onChange={(event) => setReference(event.target.value)} /></FormField> : null}
      {method === 'OTHER' ? <FormField label={t('pos.other')}><input value={otherLabel} onChange={(event) => setOtherLabel(event.target.value)} /></FormField> : null}
      <FormField label={t('pos.customer')}><input value={customerName} onChange={(event) => setCustomerName(event.target.value)} /></FormField>
      <Button disabled={busy} onClick={() => onConfirm({ method, tendered, reference, otherLabel, discount: Number(discount || 0), customerName })}>
        {busy ? t('common.loading') : t('pos.checkout')}
      </Button>
    </Modal>
  )
}
