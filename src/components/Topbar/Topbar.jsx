import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bell, Menu, Search } from 'lucide-react'
import BranchSelector from '../BranchSelector/BranchSelector.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLocale } from '../../context/LocaleContext.jsx'
import { api } from '../../services/api.js'
import './Topbar.css'

export default function Topbar({ onMenu }) {
  const { user, settings } = useAuth()
  const { t, locale, setLocale } = useLocale()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null)
  const [notes, setNotes] = useState([])
  const [openNotes, setOpenNotes] = useState(false)
  const [menu, setMenu] = useState(false)

  useEffect(() => {
    api('/api/notifications').then((data) => setNotes(data.data || [])).catch(() => setNotes([]))
  }, [])

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults(null)
      return undefined
    }
    const timer = setTimeout(() => {
      api(`/api/search?q=${encodeURIComponent(query)}`).then(setResults).catch(() => setResults(null))
    }, 250)
    return () => clearTimeout(timer)
  }, [query])

  const business = locale === 'ar' ? settings?.businessNameAr || settings?.businessName : settings?.businessName

  return (
    <header className="topbar">
      <button type="button" className="icon-btn mobile-only" onClick={onMenu} aria-label="Open menu"><Menu size={18} /></button>
      <div className="welcome">
        <h1>{locale === 'ar' ? `أهلاً بك في ${business || 'أمارا'}` : `Welcome to ${business || 'Amara'}`}</h1>
        <p>{settings?.demoMode ? (locale === 'ar' ? 'بيانات تجريبية، ليست مبيعات لحظية' : 'Demonstration data, not a live feed') : t('dashboard.subtitle')}</p>
      </div>
      <label className="top-search">
        <Search size={16} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={locale === 'ar' ? 'ابحث عن شيء' : 'Search something'} />
        {results ? (
          <div className="search-results">
            {results.products?.map((item) => <button type="button" key={item.id} onClick={() => { navigate('/products'); setResults(null) }}>{item.name}</button>)}
            {results.orders?.map((item) => <button type="button" key={item.id} onClick={() => { navigate('/orders'); setResults(null) }}>{item.number}</button>)}
            {results.employees?.map((item) => <button type="button" key={item.id} onClick={() => { navigate('/employees'); setResults(null) }}>{item.name}</button>)}
          </div>
        ) : null}
      </label>
      <div className="top-tools">
        <BranchSelector />
        <div className="top-menu">
          <button type="button" className="bell-btn" aria-label="Notifications" onClick={() => setOpenNotes((value) => !value)}>
            <Bell size={18} />
            {notes.length ? <i /> : null}
          </button>
          {openNotes ? (
            <div className="menu-pop wide">
              {notes.length ? notes.map((note) => <Link key={note.id} to={note.href} onClick={() => setOpenNotes(false)}>{note.title}</Link>) : <p>No alerts</p>}
            </div>
          ) : null}
        </div>
        <div className="top-menu">
          <button type="button" className="profile-btn" onClick={() => setMenu((value) => !value)}>
            {user?.photoUrl
              ? <img className="avatar avatar-img" src={user.photoUrl} alt="" />
              : <span className="avatar">{user?.name?.slice(0, 1)}</span>}
            <span className="profile-copy">
              <small>{user?.roleName}</small>
              <strong>{user?.name}</strong>
            </span>
          </button>
          {menu ? (
            <div className="menu-pop">
              <button type="button" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>{locale === 'en' ? t('common.arabic') : t('common.english')}</button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  )
}
