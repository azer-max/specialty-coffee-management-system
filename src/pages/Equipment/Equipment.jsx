import { useState } from 'react'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import DataTable from '../../components/DataTable/DataTable.jsx'
import Button from '../../components/Button/Button.jsx'
import Modal from '../../components/Modal/Modal.jsx'
import FormField from '../../components/FormField/FormField.jsx'
import StatusBadge from '../../components/StatusBadge/StatusBadge.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useBranch } from '../../context/BranchContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { api } from '../../services/api.js'
import { dateTime } from '../../utils/format.js'
import { useLocale } from '../../context/LocaleContext.jsx'
import AssetBoard from './sections/AssetBoard/AssetBoard.jsx'
import './Equipment.css'

export default function Equipment() {
  const { query } = useBranch()
  const { locale } = useLocale()
  const toast = useToast()
  const { data, loading, reload } = useApi(`/api/equipment?${query}`)
  const [asset, setAsset] = useState(null)

  return (
    <div className="equipment-page">
      <PageHeader title="Equipment & maintenance" subtitle="Log cleaning and manual usage when there is no sensor." />
      {loading ? <LoadingSkeleton /> : null}
      <AssetBoard>
        <DataTable rows={data?.data || []} empty="No equipment yet." columns={[
          {
            key: 'asset',
            label: 'Asset',
            render: (row) => (
              <span className="equipment-cell">
                {row.photoUrl
                  ? <img src={row.photoUrl} alt="" className="equipment-photo" loading="lazy" />
                  : <span className="equipment-fallback">{row.assetCode?.slice(0, 2)}</span>}
                <span>
                  <strong>{row.assetCode}</strong>
                  <small>{row.name}</small>
                </span>
              </span>
            ),
          },
          { key: 'type', label: 'Type' },
          { key: 'branch', label: 'Branch', render: (row) => row.branch?.name },
          { key: 'status', label: 'Status', render: (row) => <StatusBadge value={new Date(row.nextMaintenance) < new Date() ? 'LATE' : row.status} /> },
          { key: 'next', label: 'Next service', render: (row) => dateTime(row.nextMaintenance, locale) },
          { key: 'log', label: '', render: (row) => <Button variant="secondary" onClick={() => setAsset(row)}>Log work</Button> },
        ]} />
      </AssetBoard>
      <Modal open={Boolean(asset)} title={asset?.name || ''} onClose={() => setAsset(null)}>
        <form className="stack" onSubmit={async (event) => {
          event.preventDefault()
          const form = new FormData(event.target)
          try {
            await api(`/api/equipment/${asset.id}/logs`, { method: 'POST', body: { kind: form.get('kind'), notes: form.get('notes'), usageCount: form.get('usageCount') ? Number(form.get('usageCount')) : undefined, nextMaintenance: form.get('nextMaintenance') || null } })
            toast.success('Maintenance log saved.')
            setAsset(null)
            reload()
          } catch (error) { toast.error(error.message) }
        }}>
          <FormField label="Kind"><select name="kind"><option>CLEANING</option><option>MAINTENANCE</option><option>USAGE</option></select></FormField>
          <FormField label="Notes"><input name="notes" required minLength={3} /></FormField>
          <FormField label="Usage count"><input name="usageCount" type="number" /></FormField>
          <FormField label="Next date"><input name="nextMaintenance" type="date" /></FormField>
          <Button type="submit">Save log</Button>
        </form>
      </Modal>
    </div>
  )
}
