import './ToastNotification.css'

export default function ToastNotification({ toasts, onClose }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <button key={toast.id} type="button" className={`toast toast-${toast.tone}`} onClick={() => onClose(toast.id)}>
          {toast.message}
        </button>
      ))}
    </div>
  )
}
