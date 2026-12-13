import { useEffect, useRef, useState } from 'react'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import SearchInput from '../../components/SearchInput/SearchInput.jsx'
import ProductCard from '../../components/ProductCard/ProductCard.jsx'
import POSCart from '../../components/POSCart/POSCart.jsx'
import CheckoutModal from '../../components/CheckoutModal/CheckoutModal.jsx'
import Button from '../../components/Button/Button.jsx'
import Modal from '../../components/Modal/Modal.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useBranch } from '../../context/BranchContext.jsx'
import { useLocale } from '../../context/LocaleContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { api } from '../../services/api.js'
import { money as formatMoney } from '../../utils/format.js'
import CatalogPanel from './sections/CatalogPanel/CatalogPanel.jsx'
import TicketPanel from './sections/TicketPanel/TicketPanel.jsx'
import './POS.css'

function lineTotal(line, branchId) {
  const override = line.product.branches?.find((row) => row.branchId === branchId)?.price
  const base = override != null ? Number(override) : Number(line.product.price)
  const extra = Number(line.size?.priceDelta || 0) + line.options.reduce((sum, option) => sum + Number(option.priceDelta), 0)
  return (base + extra) * line.quantity
}

export default function POS() {
  const { t, locale } = useLocale()
  const { branches } = useAuth()
  const { branchId } = useBranch()
  const toast = useToast()
  const activeBranch = branchId !== 'all' ? branchId : branches[0]?.id
  const { data, loading } = useApi(activeBranch ? `/api/products?branchId=${activeBranch}&pageSize=100` : null)
  const { data: categories } = useApi('/api/categories')
  const { data: held, reload: reloadHeld } = useApi(activeBranch ? `/api/orders?branchId=${activeBranch}&status=HELD&pageSize=20` : null)
  const [category, setCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [cart, setCart] = useState([])
  const [orderType, setOrderType] = useState('DINE_IN')
  const [draft, setDraft] = useState(null)
  const [payOpen, setPayOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState(null)
  const [heldOrderId, setHeldOrderId] = useState(null)
  const [wasteOpen, setWasteOpen] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const key = useRef(crypto.randomUUID())

  useEffect(() => {
    const saved = sessionStorage.getItem(`amara.cart.${activeBranch}`)
    if (saved) setCart(JSON.parse(saved))
  }, [activeBranch])
  useEffect(() => {
    if (activeBranch) sessionStorage.setItem(`amara.cart.${activeBranch}`, JSON.stringify(cart))
  }, [cart, activeBranch])

  const products = data?.data || []
  const visible = products.filter((product) => {
    const text = `${product.name} ${product.nameAr} ${product.sku}`.toLowerCase()
    const matchesSearch = text.includes(search.toLowerCase())
    const matchesCategory = category === 'all' || product.categoryId === category
    return matchesSearch && matchesCategory
  })
  const priced = cart.map((line) => ({ ...line, total: lineTotal(line, activeBranch) }))
  const subtotal = priced.reduce((sum, line) => sum + line.total, 0)

  function addLine(product, size, options, notes, quantity) {
    setCart((current) => [...current, { key: crypto.randomUUID(), product, size, options, notes, quantity }])
    setDraft(null)
    key.current = crypto.randomUUID()
  }

  function openProduct(product) {
    const groups = (product.modifierGroups || []).map((link) => link.group)
    if (!product.sizes?.length && !groups.length) addLine(product, null, [], '', 1)
    else setDraft({ product, quantity: 1, sizeKey: product.sizes?.find((size) => size.isDefault)?.key || product.sizes?.[0]?.key, options: {}, notes: '' })
  }

  async function checkout(payment) {
    setBusy(true)
    try {
      const result = await api('/api/orders/checkout', {
        method: 'POST',
        idempotencyKey: key.current,
        body: {
          branchId: activeBranch,
          orderType,
          discount: payment.discount,
          customerName: payment.customerName,
          heldOrderId,
          items: priced.map((line) => ({
            productId: line.product.id,
            sizeKey: line.size?.key,
            modifierOptionIds: line.options.map((option) => option.id),
            quantity: line.quantity,
            notes: line.notes,
          })),
          payment: {
            method: payment.method,
            tendered: payment.tendered ? Number(payment.tendered) : undefined,
            reference: payment.reference,
            otherLabel: payment.otherLabel,
          },
        },
      })
      setReceipt(result.receipt)
      setCart([])
      setHeldOrderId(null)
      setPayOpen(false)
      key.current = crypto.randomUUID()
      toast.success('Sale recorded.')
      reloadHeld()
    } catch (error) {
      toast.error(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function hold() {
    try {
      await api('/api/orders/hold', {
        method: 'POST',
        body: {
          branchId: activeBranch,
          orderType,
          items: priced.map((line) => ({ productId: line.product.id, sizeKey: line.size?.key, modifierOptionIds: line.options.map((option) => option.id), quantity: line.quantity, notes: line.notes })),
        },
      })
      setCart([])
      toast.success('Order held.')
      reloadHeld()
    } catch (error) {
      toast.error(error.message)
    }
  }

  function resume(order) {
    const lines = order.items.map((item) => {
      const product = products.find((row) => row.id === item.productId)
      if (!product) return null
      const size = product.sizes?.find((row) => row.key === item.sizeKey) || null
      const optionIds = new Set((item.modifiers || []).map((modifier) => modifier.id))
      const options = (product.modifierGroups || []).flatMap((link) => link.group.options).filter((option) => optionIds.has(option.id))
      return { key: crypto.randomUUID(), product, size, options, notes: item.notes || '', quantity: item.quantity }
    }).filter(Boolean)
    setCart(lines)
    setHeldOrderId(order.id)
    setOrderType(order.orderType)
    setCartOpen(true)
  }

  const draftGroups = draft ? (draft.product.modifierGroups || []).map((link) => link.group) : []

  return (
    <div className="pos-page">
      <PageHeader title={t('pos.title')} crumbs={[{ label: t('nav.overview'), to: '/' }, { label: t('nav.pos') }]} actions={<Button variant="secondary" onClick={() => setWasteOpen(true)}>{t('pos.waste')}</Button>} />
      {loading ? <LoadingSkeleton /> : (
        <div className="pos-layout">
          <CatalogPanel>
            <SearchInput value={search} onChange={setSearch} placeholder={t('pos.search')} />
            <div className="category-row">
              <button type="button" className={`chip ${category === 'all' ? 'is-active' : ''}`} onClick={() => setCategory('all')}>All</button>
              {(categories?.data || []).map((item) => (
                <button type="button" key={item.id} className={`chip ${category === item.id ? 'is-active' : ''}`} onClick={() => setCategory(item.id)}>
                  {locale === 'ar' ? item.nameAr : item.name}
                </button>
              ))}
            </div>
            <div className="product-grid">
              {visible.map((product) => (
                <ProductCard key={product.id} product={product} price={formatMoney(product.price, locale)} onClick={() => openProduct(product)} />
              ))}
            </div>
          </CatalogPanel>
          <TicketPanel className={cartOpen ? 'is-open' : ''}>
            <h2>{t('pos.order')}</h2>
            {priced.length ? <POSCart lines={priced} orderType={orderType} setOrderType={setOrderType} money={(value) => formatMoney(value, locale)} onQty={(id, delta) => setCart((current) => current.map((line) => line.key === id ? { ...line, quantity: Math.max(1, line.quantity + delta) } : line))} onRemove={(id) => setCart((current) => current.filter((line) => line.key !== id))} /> : <p>{t('pos.empty')}</p>}
            <div className="ticket-total"><span>{t('pos.subtotal')}</span><strong>{formatMoney(subtotal, locale)}</strong></div>
            <Button variant="secondary" disabled={!priced.length} onClick={hold}>{t('pos.hold')}</Button>
            <Button disabled={!priced.length} onClick={() => setPayOpen(true)}>{t('pos.checkout')}</Button>
            <h3>{t('pos.held')}</h3>
            {(held?.data || []).map((order) => (
              <button type="button" key={order.id} className="held-row" onClick={() => resume(order)}>{order.number}</button>
            ))}
          </TicketPanel>
        </div>
      )}
      <button type="button" className="cart-fab" onClick={() => setCartOpen(true)}>{t('pos.order')} · {formatMoney(subtotal, locale)}</button>
      <Modal open={Boolean(draft)} title={draft?.product.name || ''} onClose={() => setDraft(null)} >
        {draft ? (
          <div className="modifier-sheet">
            {draft.product.sizes?.length ? (
              <div className="choice-row">
                {draft.product.sizes.map((size) => (
                  <button type="button" key={size.key} className={draft.sizeKey === size.key ? 'is-active' : ''} onClick={() => setDraft({ ...draft, sizeKey: size.key })}>{size.name}</button>
                ))}
              </div>
            ) : null}
            {draftGroups.map((group) => (
              <div key={group.id}>
                <p>{group.name}</p>
                <div className="choice-row">
                  {group.options.map((option) => (
                    <button type="button" key={option.id} className={draft.options[group.id] === option.id ? 'is-active' : ''} onClick={() => setDraft({ ...draft, options: { ...draft.options, [group.id]: option.id } })}>
                      {option.name}{Number(option.priceDelta) ? ` +${option.priceDelta}` : ''}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <label>{t('pos.qty')}
              <input type="number" min="1" value={draft.quantity} onChange={(event) => setDraft({ ...draft, quantity: Number(event.target.value) })} />
            </label>
            <label>{t('pos.notes')}
              <input value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
            </label>
            <Button onClick={() => {
              const missing = draftGroups.find((group) => group.required && !draft.options[group.id])
              if (missing) { toast.error(`Choose ${missing.name}.`); return }
              const size = draft.product.sizes?.find((item) => item.key === draft.sizeKey) || null
              const options = draftGroups.map((group) => group.options.find((option) => option.id === draft.options[group.id])).filter(Boolean)
              addLine(draft.product, size, options, draft.notes, draft.quantity || 1)
            }}>{t('pos.add')}</Button>
          </div>
        ) : null}
      </Modal>
      <CheckoutModal open={payOpen} busy={busy} totals={{ label: formatMoney(subtotal, locale) }} onClose={() => setPayOpen(false)} onConfirm={checkout} />
      <Modal open={Boolean(receipt)} title={t('pos.receipt')} onClose={() => setReceipt(null)}>
        {receipt ? <ReceiptView payload={receipt.payload} /> : null}
      </Modal>
      <WasteBox open={wasteOpen} onClose={() => setWasteOpen(false)} products={products} branchId={activeBranch} />
    </div>
  )
}

function ReceiptView({ payload }) {
  const { t } = useLocale()
  return (
    <div className="receipt">
      <h3>{payload.businessName}</h3>
      <p>{payload.branch?.name}</p>
      <p>{payload.number}</p>
      {payload.items.map((item, index) => <p key={index}>{item.quantity} × {item.name} · {item.lineTotal}</p>)}
      <p>{t('pos.subtotal')}: {payload.subtotal}</p>
      <p>{t('pos.discount')}: {payload.discount}</p>
      <p>{payload.taxName}: {payload.tax}</p>
      <p><strong>{t('pos.total')}: {payload.total} {payload.currency}</strong></p>
      {payload.changeDue ? <p>{t('pos.change')}: {payload.changeDue}</p> : null}
      <p>{payload.note}</p>
      <Button onClick={() => window.print()}>{t('common.print')}</Button>
    </div>
  )
}

function WasteBox({ open, onClose, products, branchId }) {
  const toast = useToast()
  const [productId, setProductId] = useState('')
  const [reason, setReason] = useState('')
  return (
    <Modal open={open} title="Log waste" onClose={onClose}>
      <label>Product
        <select value={productId} onChange={(event) => setProductId(event.target.value)}>
          <option value="">Choose</option>
          {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
        </select>
      </label>
      <label>Reason
        <input value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <Button onClick={async () => {
        const product = products.find((item) => item.id === productId)
        const required = (product?.modifierGroups || []).filter((link) => link.group.required).map((link) => link.group.options[0]?.id).filter(Boolean)
        try {
          await api('/api/inventory/waste', { method: 'POST', body: { branchId, productId, quantity: 1, reason, sizeKey: product?.sizes?.find((size) => size.isDefault)?.key, modifierOptionIds: required, orderType: 'DINE_IN' } })
          toast.success('Waste recorded and stock updated.')
          onClose()
        } catch (error) {
          toast.error(error.message)
        }
      }}>Save waste</Button>
    </Modal>
  )
}
