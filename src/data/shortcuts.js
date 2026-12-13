/**
 * Permission-gated quick actions. Each opens a real route (hash/query opens the right dialog when supported).
 * Accountant shortcuts map to finance.* permissions (no separate Accountant role in schema).
 */
export const ROLE_SHORTCUTS = {
  SUPER_ADMIN: [
    { id: 'access-accounts', label: 'Access Accounts', labelAr: 'الوصول للحسابات', to: '/employees#accounts', permission: 'employees.manage' },
    { id: 'manage-branches', label: 'Manage Branches', labelAr: 'إدارة الفروع', to: '/branches', permission: 'branches.manage' },
    { id: 'transfer-user', label: 'Transfer User', labelAr: 'نقل موظف', to: '/employees#transfer', permission: 'employees.manage' },
    { id: 'manage-permissions', label: 'Manage Permissions', labelAr: 'إدارة الصلاحيات', to: '/settings#permissions', permission: 'settings.manage' },
    { id: 'view-reports', label: 'View Reports', labelAr: 'عرض التقارير', to: '/reports', permission: 'reports.view' },
  ],
  BRANCH_MANAGER: [
    { id: 'receive-stock', label: 'Receive Stock', labelAr: 'استلام مخزون', to: '/inventory?mode=receive', permission: 'inventory.adjust' },
    { id: 'stock-count', label: 'Stock Count', labelAr: 'جرد المخزون', to: '/inventory?mode=count', permission: 'inventory.view' },
    { id: 'schedule-staff', label: 'Schedule Staff', labelAr: 'جدولة الفريق', to: '/employees#shifts', permission: 'shifts.manage' },
    { id: 'review-variances', label: 'Review Variances', labelAr: 'مراجعة الفروقات', to: '/inventory?mode=count', permission: 'inventory.count.approve' },
    { id: 'close-day', label: 'Close Day', labelAr: 'إقفال اليوم', to: '/finance?open=cash', permission: 'finance.manage' },
  ],
  HEAD_BARISTA: [
    { id: 'view-recipes', label: 'View Recipes', labelAr: 'عرض الوصفات', to: '/recipes', permission: 'recipes.manage' },
    { id: 'log-waste', label: 'Log Waste', labelAr: 'تسجيل الهدر', to: '/inventory?mode=waste', permission: 'inventory.adjust' },
    { id: 'cleaning-task', label: 'Complete Cleaning Task', labelAr: 'مهمة تنظيف', to: '/equipment', permission: 'equipment.manage' },
    { id: 'open-pos', label: 'Open POS', labelAr: 'فتح نقطة البيع', to: '/pos', permission: 'pos.checkout' },
  ],
  CASHIER: [
    { id: 'new-order', label: 'New Order', labelAr: 'طلب جديد', to: '/pos', permission: 'pos.checkout' },
    { id: 'search-product', label: 'Search Product', labelAr: 'بحث منتج', to: '/pos?focus=search', permission: 'pos.checkout' },
    { id: 'hold-order', label: 'Hold Order', labelAr: 'تعليق الطلب', to: '/pos?action=hold', permission: 'pos.checkout' },
    { id: 'checkout', label: 'Checkout', labelAr: 'الدفع', to: '/pos?action=checkout', permission: 'pos.checkout' },
  ],
  WAREHOUSE_MANAGER: [
    { id: 'receive-delivery', label: 'Receive Delivery', labelAr: 'استلام توريد', to: '/suppliers?mode=receive', permission: 'suppliers.manage' },
    { id: 'create-po', label: 'Create Purchase Order', labelAr: 'أمر شراء', to: '/suppliers?mode=po', permission: 'suppliers.manage' },
    { id: 'transfer-stock', label: 'Transfer Stock', labelAr: 'نقل مخزون', to: '/inventory?mode=transfer', permission: 'inventory.adjust' },
    { id: 'stock-count-wh', label: 'Stock Count', labelAr: 'جرد المخزون', to: '/inventory?mode=count', permission: 'inventory.view' },
  ],
  FINANCE: [
    { id: 'reconcile-cash', label: 'Reconcile Cash', labelAr: 'تسوية النقدية', to: '/finance?open=cash', permission: 'finance.manage' },
    { id: 'record-expense', label: 'Record Expense', labelAr: 'تسجيل مصروف', to: '/finance?open=expense', permission: 'finance.manage' },
    { id: 'export-report', label: 'Export Report', labelAr: 'تصدير تقرير', to: '/reports?export=1', permission: 'reports.view' },
  ],
}

export function shortcutsForUser(user, can) {
  if (!user) return []
  const roleKey = user.roleKey
  const items = [...(ROLE_SHORTCUTS[roleKey] || [])]
  // Finance shortcuts for anyone with finance permissions (no Accountant role in schema).
  if (roleKey !== 'SUPER_ADMIN' && (can('finance.manage') || can('finance.view'))) {
    for (const item of ROLE_SHORTCUTS.FINANCE) {
      if (!items.some((row) => row.id === item.id)) items.push(item)
    }
  }
  return items.filter((item) => can(item.permission))
}
