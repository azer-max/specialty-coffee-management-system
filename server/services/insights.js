import { parseRange, previousRange, zonedParts, zonedTimeToUtc, dateKey } from '../lib/dates.js'
import { branchWhere } from '../lib/access.js'
import { roundMoney } from '../lib/units.js'
import prisma from '../lib/prisma.js'

function net(order) {
  return Number(order.subtotal) - Number(order.discount)
}

function change(current, previous) {
  if (!previous) return current ? null : 0
  return roundMoney(((current - previous) / previous) * 100)
}

function orderWhere(user, query, range) {
  const branch = branchWhere(user, query.branchId)
  return {
    status: 'COMPLETED',
    completedAt: { gte: range.from, lt: range.to },
    ...(branch ? { branchId: branch } : {}),
  }
}

async function loadOrders(where) {
  return prisma.order.findMany({
    where,
    include: {
      items: { include: { product: { include: { category: true } } } },
      payments: true,
      branch: true,
      user: { select: { id: true, name: true } },
    },
  })
}

function summarize(orders) {
  const sales = roundMoney(orders.reduce((sum, order) => sum + net(order), 0))
  const grossSales = roundMoney(orders.reduce((sum, order) => sum + Number(order.subtotal), 0))
  const cogs = roundMoney(orders.reduce((sum, order) => sum + Number(order.cogs), 0))
  const tax = roundMoney(orders.reduce((sum, order) => sum + Number(order.tax), 0))
  const discount = roundMoney(orders.reduce((sum, order) => sum + Number(order.discount), 0))
  const ordersCount = orders.length
  return {
    sales,
    grossSales,
    cogs,
    tax,
    discount,
    ordersCount,
    averageOrderValue: ordersCount ? roundMoney(sales / ordersCount) : 0,
    grossProfit: roundMoney(sales - cogs),
  }
}

function byDay(orders) {
  const map = new Map()
  for (const order of orders) {
    const key = dateKey(new Date(order.completedAt))
    map.set(key, roundMoney((map.get(key) || 0) + net(order)))
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, total]) => ({ label, total }))
}

export async function buildDashboard(user, query) {
  const range = parseRange(query)
  const previous = previousRange(range)
  const settings = await prisma.businessSettings.findUnique({ where: { id: 'default' } })
  const [orders, priorOrders] = await Promise.all([
    loadOrders(orderWhere(user, query, range)),
    loadOrders(orderWhere(user, query, previous)),
  ])
  const current = summarize(orders)
  const earlier = summarize(priorOrders)
  const branch = branchWhere(user, query.branchId)
  const branchFilter = branch ? { branchId: branch } : {}

  const balances = await prisma.stockBalance.findMany({
    where: branchFilter,
    include: { ingredient: true, branch: true },
  })
  const lowStock = balances.filter((row) => Number(row.quantity) <= Number(row.ingredient.minStock))
  const onDuty = await prisma.attendance.findMany({
    where: { clockOut: null, ...(branchFilter.branchId ? { branchId: branchFilter.branchId } : {}) },
  })
  const onDutyIds = new Set(onDuty.map((row) => row.employeeId))
  const wasteMovements = await prisma.stockMovement.findMany({
    where: { type: 'WASTE', createdAt: { gte: range.from, lt: range.to }, ...branchFilter },
  })
  const priorWaste = await prisma.stockMovement.findMany({
    where: { type: 'WASTE', createdAt: { gte: previous.from, lt: previous.to }, ...branchFilter },
  })
  const wasteCost = roundMoney(wasteMovements.reduce((sum, row) => sum + Math.abs(Number(row.quantity)) * Number(row.unitCost), 0))
  const priorWasteCost = roundMoney(priorWaste.reduce((sum, row) => sum + Math.abs(Number(row.quantity)) * Number(row.unitCost), 0))

  const nowParts = zonedParts(new Date())
  const monthFrom = zonedTimeToUtc(nowParts.year, nowParts.month, 1, 0, 0, 0)
  const nextMonth = nowParts.month === 12 ? { year: nowParts.year + 1, month: 1 } : { year: nowParts.year, month: nowParts.month + 1 }
  const monthTo = zonedTimeToUtc(nextMonth.year, nextMonth.month, 1, 0, 0, 0)
  const monthOrders = await prisma.order.findMany({
    where: {
      status: 'COMPLETED',
      completedAt: { gte: monthFrom, lt: monthTo },
      ...branchFilter,
    },
  })
  const monthSales = roundMoney(monthOrders.reduce((sum, order) => sum + net(order), 0))
  const monthSalesByBranch = new Map()
  for (const order of monthOrders) {
    monthSalesByBranch.set(order.branchId, roundMoney((monthSalesByBranch.get(order.branchId) || 0) + net(order)))
  }
  const targets = await prisma.salesTarget.findMany({
    where: {
      scope: 'BRANCH',
      period: 'MONTHLY',
      startDate: { lte: range.to },
      endDate: { gte: range.from },
      ...branchFilter,
    },
    include: { branch: true },
  })
  const targetAmount = roundMoney(targets.reduce((sum, target) => sum + Number(target.amount), 0))

  const categories = new Map()
  const sellers = new Map()
  const branches = new Map()
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, total: 0 }))
  const payments = new Map()
  for (const order of orders) {
    const branchName = order.branch.name
    branches.set(branchName, roundMoney((branches.get(branchName) || 0) + net(order)))
    const hour = zonedParts(new Date(order.completedAt)).hour
    hours[hour].total = roundMoney(hours[hour].total + net(order))
    for (const payment of order.payments) {
      if (payment.method === 'REFUND') continue
      payments.set(payment.method, roundMoney((payments.get(payment.method) || 0) + Number(payment.amount)))
    }
    for (const item of order.items) {
      const category = item.product?.category?.name || 'Other'
      categories.set(category, roundMoney((categories.get(category) || 0) + Number(item.lineTotal)))
      const currentSeller = sellers.get(item.productId) || { name: item.name, quantity: 0, total: 0 }
      currentSeller.quantity += item.quantity
      currentSeller.total = roundMoney(currentSeller.total + Number(item.lineTotal))
      sellers.set(item.productId, currentSeller)
    }
  }

  const shifts = await prisma.shift.findMany({
    where: {
      startsAt: { gte: new Date(Date.now() - 36e5 * 12), lt: new Date(Date.now() + 36e5 * 18) },
      ...branchFilter,
    },
    include: { employee: true, attendance: true, branch: true },
    orderBy: { startsAt: 'asc' },
  })

  const expiring = await prisma.stockLot.findMany({
    where: {
      quantity: { gt: 0 },
      expiresAt: { lte: new Date(Date.now() + 7 * 86400000) },
      ...branchFilter,
    },
    include: { ingredient: true },
    take: 8,
  })

  return {
    demoMode: settings?.demoMode ?? true,
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    kpis: {
      sales: { value: current.sales, previous: earlier.sales, changePercent: change(current.sales, earlier.sales), sparkline: byDay(orders).map((row) => row.total) },
      orders: { value: current.ordersCount, previous: earlier.ordersCount, changePercent: change(current.ordersCount, earlier.ordersCount) },
      averageOrderValue: { value: current.averageOrderValue, previous: earlier.averageOrderValue, changePercent: change(current.averageOrderValue, earlier.averageOrderValue) },
      grossProfit: { value: current.grossProfit, previous: earlier.grossProfit, changePercent: change(current.grossProfit, earlier.grossProfit) },
      monthlyTarget: { value: monthSales, target: targetAmount, progress: targetAmount ? Math.min(100, roundMoney((monthSales / targetAmount) * 100)) : 0 },
      lowStock: { value: lowStock.length, live: true },
      activeEmployees: { value: onDuty.length, live: true },
      wasteCost: { value: wasteCost, previous: priorWasteCost, changePercent: change(wasteCost, priorWasteCost) },
    },
    salesOverTime: byDay(orders),
    salesByCategory: [...categories.entries()].map(([name, total]) => ({ name, total })),
    bestSellers: [...sellers.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 6),
    salesByBranch: [...branches.entries()].map(([name, total]) => ({ name, total })),
    hourly: hours.filter((row) => row.hour >= 7 && row.hour <= 23),
    payments: [...payments.entries()].map(([method, total]) => ({ method, total })),
    inventoryAlerts: [
      ...lowStock.slice(0, 6).map((row) => ({
        id: row.id,
        tone: Number(row.quantity) <= 0 ? 'danger' : 'warning',
        title: `${row.ingredient.name} is ${Number(row.quantity) <= 0 ? 'out of stock' : 'low'} at ${row.branch.name}`,
        detail: `${Number(row.quantity)} ${row.ingredient.unit} left`,
      })),
      ...expiring.map((lot) => ({
        id: lot.id,
        tone: 'warning',
        title: `${lot.ingredient.name} expires soon`,
        detail: lot.expiresAt ? new Date(lot.expiresAt).toISOString() : '',
      })),
    ],
    recentOrders: orders
      .slice()
      .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt))
      .slice(0, 6)
      .map((order) => ({
        id: order.id,
        number: order.number,
        total: Number(order.total),
        status: order.status,
        branch: order.branch.name,
        createdAt: order.completedAt,
        item: order.items[0]?.name || 'Sale',
        payment: order.payments.find((payment) => payment.method !== 'REFUND')?.method || '',
      })),
    shifts: shifts.map((shift) => {
      const started = shift.attendance.length > 0 || onDutyIds.has(shift.employeeId)
      const late = !started && new Date(shift.startsAt) < new Date()
      return {
        id: shift.id,
        employee: shift.employee.name,
        branch: shift.branch.name,
        startsAt: shift.startsAt,
        endsAt: shift.endsAt,
        roleLabel: shift.roleLabel,
        state: late ? 'LATE' : started ? 'ON_DUTY' : 'SCHEDULED',
      }
    }),
    targets: targets.map((target) => {
      const actual = monthSalesByBranch.get(target.branchId) || 0
      return {
        id: target.id,
        label: target.branch.name,
        amount: Number(target.amount),
        actual,
        progress: Number(target.amount) ? Math.min(100, (actual / Number(target.amount)) * 100) : 0,
      }
    }),
  }
}

export async function buildNotifications(user) {
  const branch = branchWhere(user, 'all')
  const branchFilter = branch ? { branchId: branch } : {}
  const [balances, lots, equipment, batches, counts, orders] = await Promise.all([
    prisma.stockBalance.findMany({ where: branchFilter, include: { ingredient: true, branch: true } }),
    prisma.stockLot.findMany({
      where: { quantity: { gt: 0 }, expiresAt: { lte: new Date(Date.now() + 7 * 86400000) }, ...branchFilter },
      include: { ingredient: true },
    }),
    prisma.equipment.findMany({
      where: { nextMaintenance: { lte: new Date(Date.now() + 7 * 86400000) }, ...branchFilter },
    }),
    prisma.roastBatch.findMany({ include: { branch: true }, orderBy: { roastDate: 'desc' }, take: 20 }),
    prisma.stockCount.count({ where: { status: 'PENDING', ...branchFilter } }),
    prisma.purchaseOrder.count({ where: { status: 'DRAFT', ...branchFilter } }),
  ])
  const settings = await prisma.businessSettings.findUnique({ where: { id: 'default' } })
  const items = []
  for (const row of balances) {
    if (Number(row.quantity) <= Number(row.ingredient.minStock)) {
      items.push({ id: `stock-${row.id}`, tone: 'warning', title: `${row.ingredient.name} is low at ${row.branch.name}`, href: '/inventory' })
    }
  }
  for (const lot of lots) {
    items.push({ id: `lot-${lot.id}`, tone: 'warning', title: `${lot.ingredient.name} is near its expiration date`, href: '/inventory' })
  }
  for (const asset of equipment) {
    const overdue = new Date(asset.nextMaintenance) < new Date()
    items.push({ id: `eq-${asset.id}`, tone: overdue ? 'danger' : 'warning', title: `${asset.name} maintenance is ${overdue ? 'overdue' : 'due soon'}`, href: '/equipment' })
  }
  if (settings) {
    for (const batch of batches) {
      const age = (Date.now() - new Date(batch.roastDate).getTime()) / 86400000
      const limit = settings.freshnessDegassingDays + settings.freshnessPeakDays + settings.freshnessAgingDays
      if (age >= settings.freshnessDegassingDays + settings.freshnessPeakDays) {
        items.push({ id: `roast-${batch.id}`, tone: age >= limit ? 'danger' : 'warning', title: `${batch.code} is ${age >= limit ? 'past its freshness window' : 'aging'}`, href: '/roastery' })
      }
    }
  }
  if (counts) items.push({ id: 'counts', tone: 'warning', title: `${counts} stock count${counts === 1 ? '' : 's'} waiting for review`, href: '/inventory' })
  if (orders) items.push({ id: 'pos', tone: 'neutral', title: `${orders} purchase order${orders === 1 ? '' : 's'} still in draft`, href: '/suppliers' })
  return items.slice(0, 12)
}

export { summarize, net, orderWhere }
