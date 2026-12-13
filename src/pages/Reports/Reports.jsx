import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import DataTable from '../../components/DataTable/DataTable.jsx'
import Button from '../../components/Button/Button.jsx'
import FilterBar from '../../components/FilterBar/FilterBar.jsx'
import DateRangePicker from '../../components/DateRangePicker/DateRangePicker.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useBranch } from '../../context/BranchContext.jsx'
import { rangeForPreset, rangeFromDates } from '../../utils/dates.js'
import { money } from '../../utils/format.js'
import { useLocale } from '../../context/LocaleContext.jsx'
import ReportView from './sections/ReportView/ReportView.jsx'
import './Reports.css'

const types = ['sales', 'products', 'branches', 'waste', 'consumption']

export default function Reports() {
  const { query } = useBranch()
  const { locale } = useLocale()
  const [params] = useSearchParams()
  const [type, setType] = useState('sales')
  const [range, setRange] = useState(() => rangeForPreset('month'))
  const [custom, setCustom] = useState({ from: '', to: '' })
  const { data, loading, error } = useApi(`/api/reports/${type}?${query}&from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`)
  const rows = Array.isArray(data?.data) ? data.data : []

  useEffect(() => {
    if (params.get('export') === '1') downloadCsv()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  async function downloadCsv() {
    const response = await fetch(`/api/reports/${type}?format=csv&${query}&from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`, { credentials: 'include' })
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${type}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="reports-page">
      <PageHeader title="Sales & reports" subtitle="Gross sales, net sales, and profit are labeled separately." actions={<Button variant="secondary" onClick={downloadCsv}>Download CSV</Button>} />
      <FilterBar>
        {types.map((item) => <button key={item} type="button" className={`chip ${type === item ? 'is-active' : ''}`} onClick={() => setType(item)}>{item}</button>)}
        <DateRangePicker preset={range.preset} onPreset={(preset) => setRange(rangeForPreset(preset))} onCustom={(which, value) => {
          const next = { ...custom, [which]: value }
          setCustom(next)
          if (next.from && next.to) setRange(rangeFromDates(next.from, next.to))
        }} />
      </FilterBar>
      {loading ? <LoadingSkeleton /> : null}
      {error ? <p role="alert">{error}</p> : null}
      <ReportView>
        {data?.summary ? <p>Net sales {money(data.summary.netSales, locale)} · Gross profit {money(data.summary.grossProfit, locale)} · Contribution {money(data.summary.contribution, locale)}</p> : null}
        <DataTable rows={rows.map((row, index) => ({ id: row.id || row.number || index, ...row }))} empty="No rows for this report." columns={rows[0] ? Object.keys(rows[0]).filter((key) => typeof rows[0][key] !== 'object').slice(0, 6).map((key) => ({ key, label: key })) : []} />
      </ReportView>
    </div>
  )
}
