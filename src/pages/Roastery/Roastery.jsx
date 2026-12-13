import { useState } from 'react'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import DataTable from '../../components/DataTable/DataTable.jsx'
import Button from '../../components/Button/Button.jsx'
import Modal from '../../components/Modal/Modal.jsx'
import StatusBadge from '../../components/StatusBadge/StatusBadge.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useBranch } from '../../context/BranchContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { api } from '../../services/api.js'
import RoastBoard from './sections/RoastBoard/RoastBoard.jsx'
import './Roastery.css'

export default function Roastery() {
  const { query } = useBranch()
  const toast = useToast()
  const green = useApi('/api/green-coffee')
  const batches = useApi(`/api/roast-batches?${query}`)
  const [label, setLabel] = useState(null)

  return (
    <div className="roastery-page">
      <PageHeader title="Roastery & coffee batches" subtitle="Freshness follows the rules in Settings, not a fixed guess." />
      {green.loading ? <LoadingSkeleton /> : null}
      <RoastBoard>
        <h2>Green coffee</h2>
        <DataTable rows={green.data?.data || []} empty="No green coffee lots." columns={[
          { key: 'lotNumber', label: 'Lot' },
          { key: 'originCountry', label: 'Origin' },
          { key: 'farm', label: 'Farm' },
          { key: 'process', label: 'Process' },
          { key: 'weightKg', label: 'Green kg' },
        ]} />
        <h2>Roast batches</h2>
        <DataTable rows={batches.data?.data || []} empty="No roasts yet." columns={[
          { key: 'code', label: 'Batch' },
          { key: 'stage', label: 'Freshness', render: (row) => <StatusBadge value={row.stage} /> },
          { key: 'shrinkage', label: 'Weight loss', render: (row) => `${row.shrinkage}%` },
          { key: 'profile', label: 'Profile' },
          { key: 'label', label: '', render: (row) => <Button variant="secondary" onClick={async () => setLabel(await api(`/api/roast-batches/${row.id}/label`))}>Bag label</Button> },
        ]} />
      </RoastBoard>
      <Modal open={Boolean(label)} title={label?.code || 'Label'} onClose={() => setLabel(null)}>
        {label ? (
          <div className="bag-label">
            <strong>{label.businessName}</strong>
            <p>{label.greenCoffee?.originCountry} · {label.greenCoffee?.farm}</p>
            <p>{label.profile}</p>
            <img src={label.qrDataUrl} alt={`QR code for batch ${label.code}`} />
            <p>{label.code}</p>
            <Button onClick={() => window.print()}>Print label</Button>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
