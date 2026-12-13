import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { messages } from '../i18n/messages.js'

const LocaleContext = createContext(null)

export function LocaleProvider({ children }) {
  const [locale, setLocale] = useState(() => localStorage.getItem('amara.locale') || 'en')
  useEffect(() => {
    localStorage.setItem('amara.locale', locale)
    document.documentElement.lang = locale
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr'
  }, [locale])
  const value = useMemo(() => ({
    locale,
    setLocale,
    t(key) {
      const read = (language) => key.split('.').reduce((node, part) => node?.[part], messages[language])
      const translated = read(locale)
      if (typeof translated === 'string') return translated
      const fallback = read('en')
      return typeof fallback === 'string' ? fallback : key
    },
  }), [locale])
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

export function useLocale() {
  return useContext(LocaleContext)
}
