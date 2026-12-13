import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { homePath } from '../data/roles.js'
import AppLayout from '../layouts/AppLayout/AppLayout.jsx'
import Login from '../pages/Login/Login.jsx'
import Dashboard from '../pages/Dashboard/Dashboard.jsx'
import POS from '../pages/POS/POS.jsx'
import Orders from '../pages/Orders/Orders.jsx'
import Products from '../pages/Products/Products.jsx'
import Inventory from '../pages/Inventory/Inventory.jsx'
import Recipes from '../pages/Recipes/Recipes.jsx'
import Employees from '../pages/Employees/Employees.jsx'
import Branches from '../pages/Branches/Branches.jsx'
import Suppliers from '../pages/Suppliers/Suppliers.jsx'
import Roastery from '../pages/Roastery/Roastery.jsx'
import Equipment from '../pages/Equipment/Equipment.jsx'
import Reports from '../pages/Reports/Reports.jsx'
import Finance from '../pages/Finance/Finance.jsx'
import Targets from '../pages/Targets/Targets.jsx'
import Settings from '../pages/Settings/Settings.jsx'
import Forbidden from '../pages/Forbidden/Forbidden.jsx'

function Guard({ permission, children }) {
  const { can } = useAuth()
  if (!can(permission)) return <Forbidden />
  return children
}

function Private() {
  const { user, loading } = useAuth()
  if (loading) return <p className="app-content">Loading…</p>
  if (!user) return <Navigate to="/login" replace />
  return <AppLayout />
}

function Home() {
  const { can } = useAuth()
  if (!can('dashboard.view')) return <Navigate to={homePath(can)} replace />
  return <Dashboard />
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Private />}>
        <Route index element={<Home />} />
        <Route path="pos" element={<Guard permission="pos.checkout"><POS /></Guard>} />
        <Route path="orders" element={<Guard permission="orders.view"><Orders /></Guard>} />
        <Route path="products" element={<Guard permission="products.manage"><Products /></Guard>} />
        <Route path="inventory" element={<Guard permission="inventory.view"><Inventory /></Guard>} />
        <Route path="recipes" element={<Guard permission="recipes.manage"><Recipes /></Guard>} />
        <Route path="employees" element={<Guard permission="employees.view"><Employees /></Guard>} />
        <Route path="branches" element={<Guard permission="branches.manage"><Branches /></Guard>} />
        <Route path="suppliers" element={<Guard permission="suppliers.manage"><Suppliers /></Guard>} />
        <Route path="roastery" element={<Guard permission="roastery.manage"><Roastery /></Guard>} />
        <Route path="equipment" element={<Guard permission="equipment.manage"><Equipment /></Guard>} />
        <Route path="reports" element={<Guard permission="reports.view"><Reports /></Guard>} />
        <Route path="finance" element={<Guard permission="finance.view"><Finance /></Guard>} />
        <Route path="targets" element={<Guard permission="targets.manage"><Targets /></Guard>} />
        <Route path="settings" element={<Guard permission="settings.manage"><Settings /></Guard>} />
        <Route path="forbidden" element={<Forbidden />} />
      </Route>
    </Routes>
  )
}
