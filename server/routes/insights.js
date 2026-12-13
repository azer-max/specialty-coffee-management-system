import prisma from '../lib/prisma.js'
import { asyncHandler } from '../lib/http.js'
import { parseRange } from '../lib/dates.js'
import { branchWhere, can } from '../lib/access.js'
import { requirePermission } from '../middleware/auth.js'
import { buildDashboard, buildNotifications, net } from '../services/insights.js'
import { roundMoney } from '../lib/units.js'

function csv(rows) {
  return rows.map((row) => row.map((value) => {
    const text = String(value ?? '')
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }).join(',')).join('\n')
}

async function financeSummary(user, query) {
  const range = parseRange(query)
  const branch = branchWhere(user, query.branchId)
  const where = {
    status: 'COMPLETED',
    completedAt: { gte: range.from, lt: range.to },
    ...(branch ? { branchId: branch } : {}),
  }
  const orders = await prisma.order.findMany({ where, include: { payments: true, items: true } })
  const refunds = await prisma.order.findMany({
    where: { status: { in: ['REFUNDED', 'VOIDED'] }, createdAt: { gte: range.from, lt: range.to }, ...(branch ? { branchId: branch } : {}) },
  })
  const expenses = await prisma.expense.findMany({
    where: { incurredOn: { gte: range.from, lt: range.to }, ...(branch ? { branchId: branch } : {}) },
  })
  const waste = await prisma.stockMovement.findMany({
    where: { type: 'WASTE', createdAt: { gte: range.from, lt: range.to }, ...(branch ? { branchId: branch } : {}) },
  })
  const attendance = await prisma.attendance.findMany({
    where: { clockIn: { gte: range.from, lt: range.to }, ...(branch ? { branchId: branch } : {}) },
    include: { employee: true },
  })
  const grossSales = roundMoney(orders.reduce((sum, order) => sum + Number(order.subtotal), 0))
  const discounts = roundMoney(orders.reduce((sum, order) => sum + Number(order.discount), 0))
  const netSales = roundMoney(orders.reduce((sum, order) => sum + net(order), 0))
  const tax = roundMoney(orders.reduce((sum, order) => sum + Number(order.tax), 0))
  const cogs = roundMoney(orders.reduce((sum, order) => sum + Number(order.cogs), 0))
  const grossProfit = roundMoney(netSales - cogs)
  const wasteCost = roundMoney(waste.reduce((sum, row) => sum + Math.abs(Number(row.quantity)) * Number(row.unitCost), 0))
  let labor = 0
  let wageMissing = false
  for (const row of attendance) {
    const end = row.clockOut ? new Date(row.clockOut) : new Date()
    const hours = Math.max(0, (end - new Date(row.clockIn)) / 36e5 - row.breakMinutes / 60)
    if (row.employee.hourlyCost == null) wageMissing = true
    else labor += hours * Number(row.employee.hourlyCost)
  }
  labor = roundMoney(labor)
  const operating = roundMoney(expenses.reduce((sum, expense) => sum + Number(expense.amount), 0))
  const payments = {}
  for (const order of orders) {
    for (const payment of order.payments) {
      if (payment.method === 'REFUND') continue
      payments[payment.method] = roundMoney((payments[payment.method] || 0) + Number(payment.amount))
    }
  }
  return {
    range,
    grossSales,
    discounts,
    refunds: roundMoney(refunds.reduce((sum, order) => sum + Number(order.total), 0)),
    netSales,
    tax,
    ingredientCost: cogs,
    wasteCost,
    laborCost: labor,
    wageMissing,
    operatingExpenses: operating,
    grossProfit,
    contribution: roundMoney(grossProfit - wasteCost - labor - operating),
    payments,
    expenses,
  }
}

export function insightsRouter(router) {
  router.get('/dashboard', requirePermission('dashboard.view'), asyncHandler(async (req, res) => {
    res.json(await buildDashboard(req.user, req.query))
  }))

  router.get('/notifications', requirePermission('dashboard.view'), asyncHandler(async (req, res) => {
    res.json({ data: await buildNotifications(req.user) })
  }))

  router.get('/search', requirePermission('dashboard.view'), asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim()
    if (q.length < 2) return res.json({ products: [], orders: [], employees: [] })
    const branch = branchWhere(req.user, 'all')
    const [products, orders, employees] = await Promise.all([
      prisma.product.findMany({ where: { name: { contains: q, mode: 'insensitive' } }, take: 5 }),
      prisma.order.findMany({ where: { number: { contains: q, mode: 'insensitive' }, ...(branch ? { branchId: branch } : {}) }, take: 5 }),
      can(req.user, 'employees.view')
        ? prisma.employee.findMany({ where: { name: { contains: q, mode: 'insensitive' }, ...(branch ? { branchId: branch } : {}) }, take: 5 })
        : [],
    ])
    res.json({ products, orders, employees })
  }))

  router.get('/finance/summary', requirePermission('finance.view'), asyncHandler(async (req, res) => {
    res.json(await financeSummary(req.user, req.query))
  }))

  router.get('/reports/:type', requirePermission('reports.view'), asyncHandler(async (req, res) => {
    const summary = await financeSummary(req.user, req.query)
    const range = summary.range
    const branch = branchWhere(req.user, req.query.branchId)
    const orders = await prisma.order.findMany({
      where: { status: 'COMPLETED', completedAt: { gte: range.from, lt: range.to }, ...(branch ? { branchId: branch } : {}) },
      include: { items: { include: { product: { include: { category: true } } } }, branch: true, user: { select: { id: true, name: true } }, payments: true },
    })
    let data = []
    if (req.params.type === 'sales') {
      data = orders.map((order) => ({
        number: order.number,
        branch: order.branch.name,
        cashier: order.user.name,
        netSales: net(order),
        tax: Number(order.tax),
        total: Number(order.total),
        completedAt: order.completedAt,
      }))
    } else if (req.params.type === 'products') {
      const map = new Map()
      for (const order of orders) {
        for (const item of order.items) {
          const current = map.get(item.productId) || { name: item.name, quantity: 0, sales: 0, cost: 0 }
          current.quantity += item.quantity
          current.sales += Number(item.lineTotal)
          current.cost += Number(item.unitCostSnapshot) * item.quantity
          map.set(item.productId, current)
        }
      }
      data = [...map.values()].map((row) => ({ ...row, profit: roundMoney(row.sales - row.cost), margin: row.sales ? roundMoney(((row.sales - row.cost) / row.sales) * 100) : 0 }))
    } else if (req.params.type === 'branches') {
      const map = new Map()
      for (const order of orders) {
        const current = map.get(order.branchId) || { name: order.branch.name, sales: 0, orders: 0, profit: 0 }
        current.sales += net(order)
        current.orders += 1
        current.profit += net(order) - Number(order.cogs)
        map.set(order.branchId, current)
      }
      data = [...map.values()]
    } else if (req.params.type === 'waste') {
      data = await prisma.wasteLog.findMany({
        where: { createdAt: { gte: range.from, lt: range.to }, ...(branch ? { branchId: branch } : {}) },
        include: { branch: true },
        orderBy: { createdAt: 'desc' },
      })
    } else if (req.params.type === 'consumption') {
      data = await prisma.stockMovement.findMany({
        where: { type: 'SALE', createdAt: { gte: range.from, lt: range.to }, ...(branch ? { branchId: branch } : {}) },
        include: { ingredient: true, branch: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      })
    } else {
      data = summary
    }
    if (req.query.format === 'csv') {
      const rows = Array.isArray(data) ? data : [data]
      const headers = rows[0] ? Object.keys(rows[0]).filter((key) => typeof rows[0][key] !== 'object') : ['value']
      const body = csv([headers, ...rows.map((row) => headers.map((key) => row[key]))])
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="${req.params.type}.csv"`)
      res.send(body)
      return
    }
    res.json({ data, summary })
  }))
}
