import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import DataTable from '../../components/DataTable/DataTable.jsx'
import Button from '../../components/Button/Button.jsx'
import Modal from '../../components/Modal/Modal.jsx'
import FormField from '../../components/FormField/FormField.jsx'
import StatusBadge from '../../components/StatusBadge/StatusBadge.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useBranch } from '../../context/BranchContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { api } from '../../services/api.js'
import { money } from '../../utils/format.js'
import { useLocale } from '../../context/LocaleContext.jsx'
import PurchaseBoard from './sections/PurchaseBoard/PurchaseBoard.jsx'
import './Suppliers.css'

export default function Suppliers() {
  const { can, branches } = useAuth()
  const { branchId } = useBranch()
  const { locale } = useLocale()
  const toast = useToast()
  const [params] = useSearchParams()
  const suppliers = useApi('/api/suppliers')
  const orders = useApi(`/api/purchase-orders?branchId=${branchId}`)
  const suggestions = useApi(`/api/inventory/reorder?branchId=${branchId}`)
  const [draft, setDraft] = useState(null)
  const activeBranch = branchId !== 'all' ? branchId : branches[0]?.id
  useEffect(() => {
    const mode = params.get('mode')
    if (mode === 'po' || mode === 'receive') setDraft(true)
  }, [params])

  async function createDraft(event) {
    event.preventDefault()
    const form = new FormData(event.target)
    try {
      await api('/api/purchase-orders', { method: 'POST', body: { supplierId: form.get('supplierId'), branchId: activeBranch, notes: 'Draft only. Nothing is sent to the supplier.', items: [{ ingredientId: form.get('ingredientId'), quantity: Number(form.get('quantity')), unitCost: Number(form.get('unitCost')) }] } })
      toast.success('Draft purchase order saved. It has not been sent.')
      setDraft(null)
      orders.reload()
    } catch (error) { toast.error(error.message) }
  }

  return (
    <div className="suppliers-page">
      <PageHeader title="Suppliers & purchasing" subtitle="Orders stay as drafts until someone with approval permission accepts them." actions={<Button onClick={() => setDraft(true)}>New draft order</Button>} />
      {suppliers.loading ? <LoadingSkeleton /> : null}
      <PurchaseBoard>
        <DataTable rows={suppliers.data?.data || []} empty="No suppliers yet." columns={[
          { key: 'name', label: 'Supplier' },
          { key: 'contactName', label: 'Contact' },
          { key: 'leadTimeDays', label: 'Lead time (days)' },
          { key: 'balance', label: 'Balance owed', render: (row) => money(row.balance, locale) },
        ]} />
        <h2>Suggested reorders</h2>
        {(suggestions.data?.data || []).map((row) => <p key={row.ingredientId}>{row.name}: order about {row.suggested} {row.unit} from {row.supplier || 'a supplier'}</p>)}
        <h2>Purchase orders</h2>
        <DataTable rows={orders.data?.data || []} empty="No purchase orders." columns={[
          { key: 'number', label: 'Number' },
          { key: 'supplier', label: 'Supplier', render: (row) => row.supplier?.name },
          { key: 'status', label: 'Status', render: (row) => <StatusBadge value={row.status} /> },
          { key: 'actions', label: '', render: (row) => (
            <span className="row-actions">
              {row.status === 'DRAFT' && can('purchasing.approve') ? <Button variant="secondary" onClick={async () => { await api(`/api/purchase-orders/${row.id}/approve`, { method: 'POST' }); toast.success('Approved. Still not sent to the supplier.'); orders.reload() }}>Approve</Button> : null}
              {['APPROVED', 'PARTIAL'].includes(row.status) && can('inventory.adjust') ? <Button onClick={async () => {
                await api(`/api/purchase-orders/${row.id}/receive`, { method: 'POST', body: { lines: row.items.map((item) => ({ itemId: item.id, receivedQty: Number(item.quantity) - Number(item.receivedQty), damagedQty: 0 })) } })
                toast.success('Delivery recorded and stock updated.')
                orders.reload()
              }}>Receive all</Button> : null}
            </span>
          ) },
        ]} />
      </PurchaseBoard>
      <Modal open={Boolean(draft)} title="Draft purchase order" onClose={() => setDraft(null)}>
        <form className="stack" onSubmit={createDraft}>
          <FormField label="Supplier"><select name="supplierId">{(suppliers.data?.data || []).map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></FormField>
          <FormField label="Ingredient"><select name="ingredientId">{(suggestions.data?.data || []).concat([{ ingredientId: '', name: 'Choose from suggestions' }]).filter((row) => row.ingredientId).map((row) => <option key={row.ingredientId} value={row.ingredientId}>{row.name}</option>)}</select></FormField>
          <FormField label="Quantity"><input name="quantity" type="number" step="0.001" required /></FormField>
          <FormField label="Unit cost"><input name="unitCost" type="number" step="0.01" required /></FormField>
          <Button type="submit">Save draft</Button>
        </form>
      </Modal>
    </div>
  )
}
