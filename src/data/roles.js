/**
 * Role capability matrix used by navigation home redirects and dashboard shortcuts.
 * Enforcement still comes from the permission keys on each role — never from roleKey alone.
 */
export const ROLE_MATRIX = {
  SUPER_ADMIN: {
    label: 'Super Admin',
    home: '/',
    branches: 'all (switcher scopes data to the selected branch)',
    notes: 'POS is off until pos.* is granted in Settings → Permissions.',
    pages: ['overview', 'orders', 'products', 'inventory', 'recipes', 'employees', 'branches', 'suppliers', 'roastery', 'equipment', 'reports', 'finance', 'targets', 'settings'],
    actions: ['manage branches', 'manage settings & roles', 'transfer staff between branches', 'delegated Access Account', 'view all accounts for the selected branch'],
  },
  BRANCH_MANAGER: {
    label: 'Branch Manager',
    home: '/',
    branches: 'assigned branch only',
    pages: ['overview', 'pos', 'orders', 'products', 'inventory', 'recipes', 'employees', 'suppliers', 'roastery', 'equipment', 'reports', 'finance', 'targets'],
    actions: ['checkout', 'discounts', 'void/refund', 'approve stock counts', 'manage staff & shifts', 'finance'],
  },
  HEAD_BARISTA: {
    label: 'Head Barista',
    home: '/',
    branches: 'assigned branch only',
    pages: ['overview', 'pos', 'orders', 'products', 'inventory', 'recipes', 'roastery', 'equipment'],
    actions: ['checkout', 'discounts', 'menu & recipes', 'stock adjustments', 'equipment'],
  },
  CASHIER: {
    label: 'Cashier',
    home: '/',
    branches: 'assigned branch only',
    pages: ['overview', 'pos', 'orders', 'inventory (view)'],
    actions: ['checkout', 'discounts', 'view orders & stock'],
  },
  WAREHOUSE_MANAGER: {
    label: 'Warehouse Manager',
    home: '/',
    branches: 'assigned branches',
    pages: ['overview', 'orders', 'inventory', 'suppliers', 'roastery', 'reports'],
    actions: ['receive / transfer / count / waste', 'approve POs', 'roastery batches'],
  },
}

export const SHORTCUTS = [
  { permission: 'pos.checkout', to: '/pos', label: 'Open POS', labelAr: 'فتح نقطة البيع' },
  { permission: 'orders.view', to: '/orders', label: 'Orders', labelAr: 'الطلبات' },
  { permission: 'inventory.view', to: '/inventory', label: 'Inventory', labelAr: 'المخزون' },
  { permission: 'employees.view', to: '/employees', label: 'Team', labelAr: 'الفريق' },
  { permission: 'branches.manage', to: '/branches', label: 'Branches', labelAr: 'الفروع' },
  { permission: 'suppliers.manage', to: '/suppliers', label: 'Purchasing', labelAr: 'المشتريات' },
  { permission: 'finance.view', to: '/finance', label: 'Finance', labelAr: 'المالية' },
  { permission: 'reports.view', to: '/reports', label: 'Reports', labelAr: 'التقارير' },
  { permission: 'settings.manage', to: '/settings', label: 'Settings', labelAr: 'الإعدادات' },
]

/** First working destination for a signed-in user. */
export function homePath(can) {
  if (can('dashboard.view')) return '/'
  if (can('pos.checkout')) return '/pos'
  if (can('inventory.view')) return '/inventory'
  if (can('orders.view')) return '/orders'
  if (can('employees.view')) return '/employees'
  if (can('settings.manage')) return '/settings'
  return '/'
}
