import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import StatCard from '../../components/StatCard/StatCard.jsx'
import DataTable from '../../components/DataTable/DataTable.jsx'
import Button from '../../components/Button/Button.jsx'
import Modal from '../../components/Modal/Modal.jsx'
import FormField from '../../components/FormField/FormField.jsx'
import DateRangePicker from '../../components/DateRangePicker/DateRangePicker.jsx'
import FilterBar from '../../components/FilterBar/FilterBar.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useBranch } from '../../context/BranchContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { api } from '../../services/api.js'
import { money } from '../../utils/format.js'
import { rangeForPreset, rangeFromDates } from '../../utils/dates.js'
import { useLocale } from '../../context/LocaleContext.jsx'
import FinanceBoard from './sections/FinanceBoard/FinanceBoard.jsx'
import './Finance.css'

export default function Finance() {
  const { query, branchId } = useBranch()
  const { branches, can } = useAuth()
  const { locale } = useLocale()
  const toast = useToast()
  const [params] = useSearchParams()
  const [range, setRange] = useState(() => rangeForPreset('month'))
  const [custom, setCustom] = useState({ from: '', to: '' })
  const [open, setOpen] = useState('')
  useEffect(() => {
    const next = params.get('open')
    if (next === 'cash' || next === 'expense') setOpen(next)
  }, [params])
  const summary = useApi(`/api/finance/summary?${query}&from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`)
  const activeBranch = branchId !== 'all' ? branchId : branches[0]?.id
  const cards = summary.data ? [
    ['Gross sales', summary.data.grossSales],
    ['Discounts', summary.data.discounts],
    ['Net sales', summary.data.netSales],
    ['Ingredient cost', summary.data.ingredientCost],
    ['Gross profit', summary.data.grossProfit],
    ['Waste cost', summary.data.wasteCost],
    ['Estimated labor', summary.data.laborCost],
    ['Operating expenses', summary.data.operatingExpenses],
    ['Estimated contribution', summary.data.contribution],
    ['VAT collected', summary.data.tax],
  ] : []

  return (
    <div className="finance-page">
      <PageHeader title="Expenses & finance" subtitle="Revenue is not labeled as profit. Contribution is an estimate after costs." actions={can('finance.manage') ? <><Button onClick={() => setOpen('expense')}>Add expense</Button><Button variant="secondary" onClick={() => setOpen('cash')}>Count the drawer</Button></> : null} />
      <FilterBar>
        <DateRangePicker preset={range.preset} onPreset={(preset) => setRange(rangeForPreset(preset))} onCustom={(which, value) => {
          const next = { ...custom, [which]: value }
          setCustom(next)
          if (next.from && next.to) setRange(rangeFromDates(next.from, next.to))
        }} />
      </FilterBar>
      {summary.loading ? <LoadingSkeleton /> : null}
      {summary.data?.wageMissing ? <p>Some clocked hours have no wage on file, so labor is incomplete.</p> : null}
      <FinanceBoard>
        <div className="kpi-grid">{cards.map(([label, value]) => <StatCard key={label} label={label} value={money(value, locale)} detail="This period" />)}</div>
        <DataTable rows={summary.data?.expenses || []} empty="No operating expenses in this period." columns={[
          { key: 'category', label: 'Category' },
          { key: 'description', label: 'Description' },
          { key: 'amount', label: 'Amount', render: (row) => money(row.amount, locale) },
        ]} />
      </FinanceBoard>
      <Modal open={Boolean(open)} title={open === 'cash' ? 'Cash drawer' : 'Expense'} onClose={() => setOpen('')}>
        <form className="stack" onSubmit={async (event) => {
          event.preventDefault()
          const form = Object.fromEntries(new FormData(event.target).entries())
          try {
            if (open === 'expense') await api('/api/expenses', { method: 'POST', body: { ...form, amount: Number(form.amount), branchId: activeBranch } })
            else await api('/api/cash-reconciliations', { method: 'POST', body: { branchId: activeBranch, businessDate: form.businessDate, openingFloat: Number(form.openingFloat), countedCash: Number(form.countedCash), notes: form.notes } })
            toast.success('Saved.')
            setOpen('')
            summary.reload()
          } catch (error) { toast.error(error.message) }
        }}>
          {open === 'expense' ? <>
            <FormField label="Category"><input name="category" required /></FormField>
            <FormField label="Amount"><input name="amount" type="number" step="0.01" required /></FormField>
            <FormField label="Date"><input name="incurredOn" type="date" required /></FormField>
            <FormField label="Description"><input name="description" required /></FormField>
            <FormField label="Paid with"><input name="paymentMethod" defaultValue="CASH" required /></FormField>
          </> : <>
            <FormField label="Business date"><input name="businessDate" type="date" required /></FormField>
            <FormField label="Opening float"><input name="openingFloat" type="number" step="0.01" required /></FormField>
            <FormField label="Counted cash"><input name="countedCash" type="number" step="0.01" required /></FormField>
            <FormField label="Notes"><input name="notes" /></FormField>
          </>}
          <Button type="submit">Save</Button>
        </form>
      </Modal>
    </div>
  )
}
