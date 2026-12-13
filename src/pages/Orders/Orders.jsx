import { useState } from 'react'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import DataTable from '../../components/DataTable/DataTable.jsx'
import FilterBar from '../../components/FilterBar/FilterBar.jsx'
import SearchInput from '../../components/SearchInput/SearchInput.jsx'
import StatusBadge from '../../components/StatusBadge/StatusBadge.jsx'
import Button from '../../components/Button/Button.jsx'
import ConfirmationDialog from '../../components/ConfirmationDialog/ConfirmationDialog.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useBranch } from '../../context/BranchContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { api } from '../../services/api.js'
import { dateTime, money } from '../../utils/format.js'
import { useLocale } from '../../context/LocaleContext.jsx'
import OrderList from './sections/OrderList/OrderList.jsx'
import './Orders.css'

export default function Orders() {
  const { query } = useBranch()
  const { can } = useAuth()
  const { locale } = useLocale()
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(null)
  const { data, loading, error, reload } = useApi(`/api/orders?${query}&pageSize=30&search=${encodeURIComponent(search)}${status ? `&status=${status}` : ''}`)

  async function act() {
    try {
      await api(`/api/orders/${pending.id}/${pending.action}`, { method: 'POST' })
      toast.success('Order updated.')
      setPending(null)
      reload()
    } catch (err) {
      toast.error(err.message)
    }
  }

  return (
    <div className="orders-page">
      <PageHeader title="Orders" subtitle="Completed, held, refunded, and voided sales." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Orders' }]} />
      <FilterBar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search order number" />
        {['', 'COMPLETED', 'HELD', 'REFUNDED', 'VOIDED'].map((item) => (
          <button key={item || 'all'} type="button" className={`chip ${status === item ? 'is-active' : ''}`} onClick={() => setStatus(item)}>{item || 'All'}</button>
        ))}
      </FilterBar>
      {loading ? <LoadingSkeleton /> : null}
      {error ? <p role="alert">{error}</p> : null}
      {data ? (
        <OrderList>
          <DataTable
            empty="No orders match this filter."
            rows={data.data}
            columns={[
              { key: 'number', label: 'Order' },
              { key: 'branch', label: 'Branch', render: (row) => row.branch?.name },
              { key: 'status', label: 'Status', render: (row) => <StatusBadge value={row.status} /> },
              { key: 'total', label: 'Total', render: (row) => money(row.total, locale) },
              { key: 'when', label: 'Time', render: (row) => dateTime(row.completedAt || row.createdAt, locale) },
              { key: 'actions', label: 'Actions', render: (row) => (
                <span className="row-actions">
                  {row.status === 'COMPLETED' && can('pos.refund') ? <Button variant="secondary" onClick={() => setPending({ id: row.id, action: 'refund' })}>Refund</Button> : null}
                  {row.status === 'COMPLETED' && can('pos.void') ? <Button variant="danger" onClick={() => setPending({ id: row.id, action: 'void' })}>Void</Button> : null}
                  {row.status === 'HELD' ? <Button variant="secondary" onClick={() => setPending({ id: row.id, action: 'cancel' })}>Cancel</Button> : null}
                  {row.payments?.some((payment) => payment.method === 'INSTAPAY' && payment.verificationStatus === 'PENDING') && can('pos.refund') ? <Button variant="secondary" onClick={async () => { await api(`/api/payments/${row.payments.find((payment) => payment.method === 'INSTAPAY').id}/verify`, { method: 'POST' }); toast.success('InstaPay reference checked.'); reload() }}>Verify InstaPay</Button> : null}
                </span>
              ) },
            ]}
          />
        </OrderList>
      ) : null}
      <ConfirmationDialog open={Boolean(pending)} title="Confirm this order change" message="This is recorded in the audit log. Refunds and voids put ingredients back once." confirmLabel="Continue" onClose={() => setPending(null)} onConfirm={act} />
    </div>
  )
}
