import { NavLink } from 'react-router-dom'
import { Menu } from 'lucide-react'
import { mobileNavigation } from '../../data/navigation.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLocale } from '../../context/LocaleContext.jsx'
import './MobileNavigation.css'

export default function MobileNavigation({ onMore }) {
  const { t } = useLocale()
  const { can } = useAuth()
  const items = mobileNavigation.filter((item) => can(item.permission))
  return (
    <nav className="mobile-nav" aria-label="Mobile">
      {items.map((item) => {
        const Icon = item.icon
        return (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => isActive ? 'is-active' : ''}>
            <Icon size={18} />
            <span>{t(item.label)}</span>
          </NavLink>
        )
      })}
      <button type="button" onClick={onMore}><Menu size={18} /><span>More</span></button>
    </nav>
  )
}
