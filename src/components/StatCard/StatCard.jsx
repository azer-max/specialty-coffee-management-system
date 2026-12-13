import { Link } from 'react-router-dom'
import './StatCard.css'

export default function StatCard({ label, value, detail, change, href, live }) {
  const body = (
    <>
      <span>{label}</span>
      <strong>{value}</strong>
      <small className={change > 0 ? 'up' : change < 0 ? 'down' : ''}>
        {live ? detail : detail}
      </small>
    </>
  )
  return href ? <Link to={href} className="stat-card">{body}</Link> : <article className="stat-card">{body}</article>
}
