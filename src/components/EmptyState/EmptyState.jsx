import './EmptyState.css'

export default function EmptyState({ title, detail, action }) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      {detail ? <p>{detail}</p> : null}
      {action}
    </div>
  )
}
