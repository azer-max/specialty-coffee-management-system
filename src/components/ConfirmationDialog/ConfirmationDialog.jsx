import Button from '../Button/Button.jsx'
import Modal from '../Modal/Modal.jsx'
import './ConfirmationDialog.css'

export default function ConfirmationDialog({ open, title, message, confirmLabel, tone = 'danger', busy, onConfirm, onClose }) {
  return (
    <Modal open={open} title={title} onClose={onClose}>
      <p className="confirm-copy">{message}</p>
      <div className="confirm-actions">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>
          {busy ? 'Working…' : confirmLabel}
        </Button>
      </div>
    </Modal>
  )
}
