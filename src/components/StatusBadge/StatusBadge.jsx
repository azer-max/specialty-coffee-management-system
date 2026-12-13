import './StatusBadge.css'

const tones = { OK: 'success', COMPLETED: 'success', ACTIVE: 'success', APPROVED: 'success', RECEIVED: 'success', OPERATIONAL: 'success', PEAK: 'success', VERIFIED: 'success', ON_DUTY: 'success', LOW: 'warning', PENDING: 'warning', PARTIAL: 'warning', HELD: 'warning', AGING: 'warning', DRAFT: 'warning', LATE: 'warning', DEGASSING: 'warning', OUT: 'danger', REFUNDED: 'danger', VOIDED: 'danger', CANCELLED: 'danger', EXPIRED: 'danger', INACTIVE: 'neutral', SCHEDULED: 'neutral' }

export default function StatusBadge({ value }) {
  const tone = tones[value] || 'neutral'
  return <span className={`badge badge-${tone}`}>{String(value || '').replaceAll('_', ' ')}</span>
}
