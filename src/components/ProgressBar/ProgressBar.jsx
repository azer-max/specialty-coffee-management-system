import './ProgressBar.css'

export default function ProgressBar({ value = 0, label }) {
  const width = Math.max(0, Math.min(100, value))
  return (
    <div className="progress">
      <div className="progress-track" role="progressbar" aria-valuenow={Math.round(width)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <span style={{ width: `${width}%` }} />
      </div>
      {label ? <small>{label}</small> : null}
    </div>
  )
}
