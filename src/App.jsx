import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext.jsx'
import { BranchProvider } from './context/BranchContext.jsx'
import { LocaleProvider } from './context/LocaleContext.jsx'
import { ToastProvider } from './context/ToastContext.jsx'
import AppRoutes from './routes/AppRoutes.jsx'

export default function App() {
  return (
    <LocaleProvider>
      <ToastProvider>
        <AuthProvider>
          <BranchProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </BranchProvider>
        </AuthProvider>
      </ToastProvider>
    </LocaleProvider>
  )
}
