import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import ToastNotification from '../components/ToastNotification/ToastNotification.jsx'

const ToastContext = createContext(null)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const push = useCallback((tone, message) => {
    const id = crypto.randomUUID()
    setToasts((current) => [...current, { id, tone, message }])
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4200)
  }, [])
  const value = useMemo(() => ({
    success: (message) => push('success', message),
    error: (message) => push('error', message),
  }), [push])
  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastNotification toasts={toasts} onClose={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />
    </ToastContext.Provider>
  )
}

export function useToast() {
  return useContext(ToastContext)
}
