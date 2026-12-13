import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import StatCard from '../../components/StatCard/StatCard.jsx'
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
import StockBoard from './sections/StockBoard/StockBoard.jsx'
import './Inventory.css'

export default function Inventory() {
  const { query, branchId } = useBranch()
  const { branches, can } = useAuth()
  const { locale } = useLocale()
  const toast = useToast()
  const [params] = useSearchParams()
  const [mode, setMode] = useState('')
  useEffect(() => {
    const next = params.get('mode')
    if (next && ['receive', 'transfer', 'count', 'adjust', 'waste'].includes(next)) setMode(next)
  }, [params])
  const summary = useApi(`/api/inventory/summary?${query}`)
  const balances = useApi(`/api/inventory/balances?${query}&pageSize=100`)
  const movements = useApi(`/api/inventory/movements?${query}&pageSize=20`)
  const suggestions = useApi(`/api/inventory/reorder?${query}`)
  const ingredients = useApi('/api/ingredients')
  const activeBranch = branchId !== 'all' ? branchId : branches[0]?.id

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.target)
    const body = Object.fromEntries(form.entries())
    try {
      if (mode === 'receive') {
        await api('/api/inventory/receive', { method: 'POST', body: { ...body, quantity: Number(body.quantity), unitCost: Number(body.unitCost), branchId: body.branchId || activeBranch } })
      } else if (mode === 'transfer') {
        await api('/api/inventory/transfer', { method: 'POST', body: { ...body, quantity: Number(body.quantity) } })
      } else if (mode === 'adjust') {
        await api('/api/inventory/adjust', { method: 'POST', body: { ...body, quantity: Number(body.quantity), branchId: body.branchId || activeBranch } })
      } else if (mode === 'count') {
        await api('/api/inventory/count', { method: 'POST', body: { branchId: activeBranch, notes: body.reason, lines: [{ ingredientId: body.ingredientId, physicalQty: Number(body.physicalQty) }] } })
      } else if (mode === 'waste') {
        await api('/api/inventory/waste', { method: 'POST', body: { branchId: activeBranch, ingredientId: body.ingredientId, quantity: Number(body.quantity), reason: body.reason } })
      }
      toast.success('Stock updated and the reason was saved.')
      setMode('')
      summary.reload(); balances.reload(); movements.reload(); suggestions.reload()
    } catch (error) {
      toast.error(error.message)
    }
  }

  return (
    <div className="inventory-page">
      <PageHeader title="Inventory" subtitle="Every quantity change is written to the stock ledger." actions={can('inventory.adjust') ? <>
        <Button onClick={() => setMode('receive')}>Receive</Button>
        <Button variant="secondary" onClick={() => setMode('transfer')}>Transfer</Button>
        <Button variant="secondary" onClick={() => setMode('count')}>Count</Button>
        <Button variant="secondary" onClick={() => setMode('adjust')}>Adjust</Button>
        <Button variant="secondary" onClick={() => setMode('waste')}>Waste</Button>
      </> : null} />
      {summary.loading ? <LoadingSkeleton rows={2} /> : null}
      {summary.data ? (
        <StockBoard>
          <div className="kpi-grid">
            <StatCard label="Stock value" value={money(summary.data.stockValue, locale)} detail="At average cost" />
            <StatCard label="Low stock" value={summary.data.lowStock} detail="Below minimum" live />
            <StatCard label="Out of stock" value={summary.data.outOfStock} detail="Needs a delivery" live />
            <StatCard label="Expiring" value={summary.data.expiring} detail="Within 7 days" live />
          </div>
          {(summary.data.alerts || []).slice(0, 4).map((alert) => <p key={alert.id}>{alert.title}</p>)}
          <h2>Reorder suggestions</h2>
          {(suggestions.data?.data || []).map((row) => <p key={`${row.ingredientId}-${row.branchId}`}>{row.name} at {row.branch}: suggest {row.suggested} {row.unit}</p>)}
          <DataTable rows={balances.data?.data || []} empty="No stock records." columns={[
            { key: 'name', label: 'Ingredient', render: (row) => row.ingredient.name },
            { key: 'branch', label: 'Branch', render: (row) => row.branch.name },
            { key: 'qty', label: 'On hand', render: (row) => `${row.quantity} ${row.ingredient.unit}` },
            { key: 'status', label: 'Status', render: (row) => <StatusBadge value={row.status} /> },
            { key: 'value', label: 'Value', render: (row) => money(row.stockValue, locale) },
          ]} />
          <h2>Recent movements</h2>
          <DataTable rows={movements.data?.data || []} empty="No movements yet." columns={[
            { key: 'type', label: 'Type', render: (row) => <StatusBadge value={row.type} /> },
            { key: 'item', label: 'Item', render: (row) => row.ingredient.name },
            { key: 'qty', label: 'Qty', render: (row) => `${row.quantity} ${row.unit}` },
            { key: 'reason', label: 'Reason' },
          ]} />
        </StockBoard>
      ) : null}
      <Modal open={Boolean(mode)} title={mode} onClose={() => setMode('')}>
        <form className="stack" onSubmit={submit}>
          <FormField label="Ingredient">
            <select name="ingredientId" required>{(ingredients.data?.data || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          </FormField>
          {mode === 'transfer' ? (
            <>
              <FormField label="From"><select name="fromBranchId">{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></FormField>
              <FormField label="To"><select name="toBranchId">{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></FormField>
            </>
          ) : <input type="hidden" name="branchId" value={activeBranch || ''} />}
          {mode === 'count' ? <FormField label="Counted quantity"><input name="physicalQty" type="number" step="0.001" required /></FormField> : <FormField label="Quantity"><input name="quantity" type="number" step="0.001" required /></FormField>}
          {mode === 'receive' ? <FormField label="Unit cost"><input name="unitCost" type="number" step="0.01" required /></FormField> : null}
          <FormField label="Reason"><input name="reason" required minLength={3} /></FormField>
          <Button type="submit">Save</Button>
        </form>
      </Modal>
    </div>
  )
}
