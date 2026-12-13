import { useState } from 'react'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useBranch } from '../../context/BranchContext.jsx'
import { useLocale } from '../../context/LocaleContext.jsx'
import { rangeForPreset, rangeFromDates } from '../../utils/dates.js'
import RoleHero from './sections/RoleHero/RoleHero.jsx'
import RoleShortcuts from './sections/RoleShortcuts/RoleShortcuts.jsx'
import KpiGrid from './sections/KpiGrid/KpiGrid.jsx'
import SalesCharts from './sections/SalesCharts/SalesCharts.jsx'
import OperationsPulse from './sections/OperationsPulse/OperationsPulse.jsx'
import './Dashboard.css'

export default function Dashboard() {
  const { t } = useLocale()
  const { can, user } = useAuth()
  const { query } = useBranch()
  const [range, setRange] = useState(() => rangeForPreset('today'))
  const [custom, setCustom] = useState({ from: '', to: '' })
  const showOps = can('dashboard.view') && ['SUPER_ADMIN', 'BRANCH_MANAGER', 'WAREHOUSE_MANAGER'].includes(user?.roleKey)
  const showCharts = can('reports.view') || showOps
  const { data, loading, error, reload } = useApi(
    can('dashboard.view')
      ? `/api/dashboard?${query}&from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`
      : null,
  )

  function onCustom(which, value) {
    const next = { ...custom, [which]: value }
    setCustom(next)
    if (next.from && next.to) setRange(rangeFromDates(next.from, next.to))
  }

  return (
    <div className="dashboard-page">
      <RoleHero />
      <RoleShortcuts />
      {loading ? <LoadingSkeleton rows={3} /> : null}
      {error ? <p role="alert">{error} <button type="button" onClick={reload}>{t('common.retry')}</button></p> : null}
      {data ? (
        <>
          <KpiGrid kpis={data.kpis} />
          {showCharts ? (
            <SalesCharts data={data} preset={range.preset} onPreset={(preset) => setRange(rangeForPreset(preset))} onCustom={onCustom} />
          ) : null}
          {showOps ? <OperationsPulse data={data} /> : null}
        </>
      ) : null}
    </div>
  )
}
