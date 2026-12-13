import { NavLink } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { navigation } from '../../data/navigation.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLocale } from '../../context/LocaleContext.jsx'
import './Sidebar.css'

export default function Sidebar({ collapsed, open, onNavigate, onCollapse }) {
  const { can, logout } = useAuth()
  const { t } = useLocale()
  const items = navigation.filter((item) => can(item.permission))
  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''} ${open ? 'is-open' : ''}`}>
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">A</span>
      </div>
      <nav aria-label="Primary">
        {items.map((item) => {
          const Icon = item.icon
          return (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} title={t(item.label)} onClick={onNavigate} className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}>
              <Icon size={18} />
              {collapsed ? null : <span>{t(item.label)}</span>}
            </NavLink>
          )
        })}
      </nav>
      <button type="button" className="logout-link" onClick={logout}>
        <LogOut size={18} />
        {collapsed ? null : <span>{t('common.signOut')}</span>}
      </button>
      <button type="button" className="collapse-fab desktop-only" onClick={onCollapse} aria-label="Collapse sidebar">
        {collapsed ? '›' : '‹'}
      </button>
    </aside>
  )
}
