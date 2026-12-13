import { Link } from 'react-router-dom'
import './PageHeader.css'

export default function PageHeader({ title, subtitle, actions, crumbs = [] }) {
  return (
    <header className="page-header">
      {crumbs.length ? (
        <nav className="crumbs" aria-label="Breadcrumb">
          {crumbs.map((crumb, index) => (
            <span key={crumb.label}>
              {crumb.to && index < crumbs.length - 1 ? <Link to={crumb.to}>{crumb.label}</Link> : crumb.label}
              {index < crumbs.length - 1 ? <span aria-hidden="true"> / </span> : null}
            </span>
          ))}
        </nav>
      ) : null}
      <div className="page-header-row">
        <div>
          <h1>{title}</h1>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        <div className="page-actions">{actions}</div>
      </div>
    </header>
  )
}
