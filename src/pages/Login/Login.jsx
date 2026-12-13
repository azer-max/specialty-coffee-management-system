import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate } from 'react-router-dom'
import Button from '../../components/Button/Button.jsx'
import FormField from '../../components/FormField/FormField.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLocale } from '../../context/LocaleContext.jsx'
import { homePath } from '../../data/roles.js'
import './Login.css'

const DEMO_ACCOUNTS = [
  { email: 'amira.hassan@amara.cafe', role: 'Super Admin', note: 'No POS until granted' },
  { email: 'karim.nabil@amara.cafe', role: 'Branch Manager', note: 'Zamalek + POS' },
  { email: 'nour.fathy@amara.cafe', role: 'Head Barista', note: 'Zamalek + POS' },
  { email: 'omar.said@amara.cafe', role: 'Cashier', note: 'Zamalek + POS' },
  { email: 'layla.adel@amara.cafe', role: 'Cashier', note: 'New Cairo + POS' },
  { email: 'hala.magdy@amara.cafe', role: 'Warehouse', note: 'Both branches · no POS' },
]

export default function Login() {
  const { login, user, can } = useAuth()
  const { t, locale, setLocale } = useLocale()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { register, handleSubmit, setValue } = useForm({
    defaultValues: { email: 'amira.hassan@amara.cafe', password: 'Demo1234!' },
  })
  if (user) return <Navigate to={homePath(can)} replace />

  async function onSubmit(values) {
    setBusy(true)
    setError('')
    try {
      await login(values.email, values.password)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login-page">
      <div className="login-visual" aria-hidden="true">
        <img
          src="https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1400&q=70"
          alt=""
        />
        <div className="login-visual__shade">
          <p className="login-brand">Amara Coffee</p>
          <p>Specialty operations for every branch.</p>
        </div>
      </div>
      <form className="login-card" onSubmit={handleSubmit(onSubmit)}>
        <span className="brand-mark">A</span>
        <h1>{t('login.title')}</h1>
        <p>{t('login.subtitle')}</p>
        <FormField label={t('login.email')}>
          <input type="email" autoComplete="username" {...register('email', { required: true })} />
        </FormField>
        <FormField label={t('login.password')}>
          <input type="password" autoComplete="current-password" {...register('password', { required: true })} />
        </FormField>
        {error ? <p className="login-error" role="alert">{error}</p> : null}
        <Button type="submit" disabled={busy}>{busy ? t('common.loading') : t('login.submit')}</Button>
        <p className="login-hint">{t('login.demoHint')}</p>
        <ul className="demo-accounts">
          {DEMO_ACCOUNTS.map((account) => (
            <li key={account.email}>
              <button
                type="button"
                onClick={() => {
                  setValue('email', account.email)
                  setValue('password', 'Demo1234!')
                }}
              >
                <strong>{account.role}</strong>
                <span>{account.email}</span>
                <small>{account.note}</small>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-ghost" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>
          {locale === 'en' ? t('common.arabic') : t('common.english')}
        </button>
      </form>
    </main>
  )
}
