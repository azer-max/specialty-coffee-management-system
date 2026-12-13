import {
  BarChart3,
  Coffee,
  Flame,
  LayoutDashboard,
  Receipt,
  Settings,
  ShoppingBag,
  Store,
  Target,
  Truck,
  Users,
  UtensilsCrossed,
  Wallet,
  Warehouse,
  Wrench,
} from 'lucide-react'

export const navigation = [
  { to: '/', label: 'nav.overview', icon: LayoutDashboard, permission: 'dashboard.view' },
  { to: '/pos', label: 'nav.pos', icon: ShoppingBag, permission: 'pos.checkout' },
  { to: '/orders', label: 'nav.orders', icon: Receipt, permission: 'orders.view' },
  { to: '/products', label: 'nav.products', icon: Coffee, permission: 'products.manage' },
  { to: '/inventory', label: 'nav.inventory', icon: Warehouse, permission: 'inventory.view' },
  { to: '/recipes', label: 'nav.recipes', icon: UtensilsCrossed, permission: 'recipes.manage' },
  { to: '/employees', label: 'nav.employees', icon: Users, permission: 'employees.view' },
  { to: '/branches', label: 'nav.branches', icon: Store, permission: 'branches.manage' },
  { to: '/suppliers', label: 'nav.suppliers', icon: Truck, permission: 'suppliers.manage' },
  { to: '/roastery', label: 'nav.roastery', icon: Flame, permission: 'roastery.manage' },
  { to: '/equipment', label: 'nav.equipment', icon: Wrench, permission: 'equipment.manage' },
  { to: '/reports', label: 'nav.reports', icon: BarChart3, permission: 'reports.view' },
  { to: '/finance', label: 'nav.finance', icon: Wallet, permission: 'finance.view' },
  { to: '/targets', label: 'nav.targets', icon: Target, permission: 'targets.manage' },
  { to: '/settings', label: 'nav.settings', icon: Settings, permission: 'settings.manage' },
]

export const mobileNavigation = [
  { to: '/', label: 'nav.overview', icon: LayoutDashboard, permission: 'dashboard.view' },
  { to: '/pos', label: 'nav.pos', icon: ShoppingBag, permission: 'pos.checkout' },
  { to: '/orders', label: 'nav.orders', icon: Receipt, permission: 'orders.view' },
  { to: '/inventory', label: 'nav.inventory', icon: Warehouse, permission: 'inventory.view' },
]
