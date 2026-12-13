import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import Sidebar from '../../components/Sidebar/Sidebar.jsx'
import Topbar from '../../components/Topbar/Topbar.jsx'
import MobileNavigation from '../../components/MobileNavigation/MobileNavigation.jsx'
import ActingBanner from '../../components/ActingBanner/ActingBanner.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLocale } from '../../context/LocaleContext.jsx'
import './AppLayout.css'

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false)
  const [open, setOpen] = useState(false)
  const { settings } = useAuth()
  const { t } = useLocale()
  return (
    <div className={`app-shell ${collapsed ? 'is-collapsed' : ''}`}>
      <a className="skip-link" href="#main">Skip to content</a>
      {open ? <button type="button" className="scrim" aria-label="Close menu" onClick={() => setOpen(false)} /> : null}
      <Sidebar collapsed={collapsed} open={open} onNavigate={() => setOpen(false)} onCollapse={() => setCollapsed((value) => !value)} />
      <div className="app-main">
        <Topbar collapsed={collapsed} onCollapse={() => setCollapsed((value) => !value)} onMenu={() => setOpen(true)} />
        <ActingBanner />
        {settings?.demoMode ? <p className="demo-banner"><strong>{t('common.demo')}.</strong> {t('common.demoDetail')}</p> : null}
        <main id="main" className="app-content">
          <Outlet />
        </main>
      </div>
      <MobileNavigation onMore={() => setOpen(true)} />
    </div>
  )
}
