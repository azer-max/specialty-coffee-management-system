import prisma from '../lib/prisma.js'
import { asyncHandler, pageParams } from '../lib/http.js'
import { HttpError } from '../lib/errors.js'
import { parse, z } from '../lib/validate.js'
import { requirePermission } from '../middleware/auth.js'
import { assertBranch, branchWhere, can } from '../lib/access.js'
import { buildPricedItems, checkoutOrder, refundOrVoid } from '../services/checkout.js'
import { audit } from '../services/audit.js'
import { roundMoney } from '../lib/units.js'
import { dateKey } from '../lib/dates.js'

const saleItem = z.object({
  productId: z.string(),
  sizeKey: z.string().optional().nullable(),
  modifierOptionIds: z.array(z.string()).optional(),
  quantity: z.number().int().positive(),
  notes: z.string().optional().nullable(),
})

const saleBody = z.object({
  branchId: z.string(),
  orderType: z.enum(['DINE_IN', 'TAKEAWAY']),
  notes: z.string().optional().nullable(),
  customerId: z.string().optional().nullable(),
  customerName: z.string().optional().nullable(),
  customerPhone: z.string().optional().nullable(),
  terminalId: z.string().optional().nullable(),
  discount: z.number().min(0).optional(),
  heldOrderId: z.string().optional().nullable(),
  items: z.array(saleItem).min(1, 'Add at least one product.'),
  payment: z.object({
    method: z.enum(['CASH', 'CARD', 'INSTAPAY', 'OTHER']),
    tendered: z.number().optional(),
    reference: z.string().optional().nullable(),
    otherLabel: z.string().optional().nullable(),
  }).optional(),
})

async function nextHeldNumber(branch) {
  const key = dateKey(new Date(), branch.timezone || 'Africa/Cairo')
  const existing = await prisma.orderSequence.findUnique({ where: { branchId_dateKey: { branchId: branch.id, dateKey: key } } })
  const value = (existing?.value || 0) + 1
  await prisma.orderSequence.upsert({
    where: { branchId_dateKey: { branchId: branch.id, dateKey: key } },
    update: { value },
    create: { branchId: branch.id, dateKey: key, value },
  })
  return `${branch.code}-${key}-${String(value).padStart(4, '0')}`
}

export function orderRouter(router) {
  router.get('/orders', requirePermission('orders.view'), asyncHandler(async (req, res) => {
    const { page, pageSize, skip, take } = pageParams(req.query)
    const branch = branchWhere(req.user, req.query.branchId)
    const where = {
      ...(branch ? { branchId: branch } : {}),
      ...(req.query.status ? { status: req.query.status } : {}),
      ...(req.query.search ? { number: { contains: req.query.search, mode: 'insensitive' } } : {}),
      ...(req.query.from && req.query.to ? { createdAt: { gte: new Date(req.query.from), lt: new Date(req.query.to) } } : {}),
    }
    const [total, data] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({
        where,
        include: { items: true, payments: true, branch: true, user: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
    ])
    res.json({ data, page, pageSize, total })
  }))

  router.get('/orders/:id', requirePermission('orders.view'), asyncHandler(async (req, res) => {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { items: true, payments: true, receipt: true, branch: true, user: { select: { id: true, name: true } }, customer: true },
    })
    if (!order) throw new HttpError(404, 'Order not found.')
    assertBranch(req.user, order.branchId)
    res.json(order)
  }))

  router.post('/orders/hold', requirePermission('pos.checkout'), asyncHandler(async (req, res) => {
    const body = parse(saleBody.omit({ payment: true }), req.body)
    assertBranch(req.user, body.branchId)
    const [settings, branch] = await Promise.all([
      prisma.businessSettings.findUnique({ where: { id: 'default' } }),
      prisma.branch.findUnique({ where: { id: body.branchId } }),
    ])
    const { priced } = await buildPricedItems(prisma, {
      branchId: body.branchId,
      items: body.items,
      orderType: body.orderType,
      settings,
      soldAt: new Date(),
    })
    const subtotal = roundMoney(priced.reduce((sum, line) => sum + line.lineTotal, 0))
    const number = await nextHeldNumber(branch)
    const order = await prisma.order.create({
      data: {
        number,
        branchId: body.branchId,
        userId: req.user.id,
        status: 'HELD',
        orderType: body.orderType,
        subtotal,
        total: subtotal,
        notes: body.notes || null,
        heldName: body.customerName || body.notes || number,
        items: {
          create: priced.map((line) => ({
            productId: line.product.id,
            name: line.product.name,
            sizeKey: line.size?.key || null,
            sizeName: line.size?.name || null,
            modifiers: line.selected.map((option) => ({ id: option.id, name: option.name, nameAr: option.nameAr, priceDelta: Number(option.priceDelta) })),
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            unitCostSnapshot: line.unitCost,
            lineTotal: line.lineTotal,
            recipeRevisionId: line.revision?.id || null,
            notes: line.notes,
          })),
        },
      },
      include: { items: true },
    })
    res.status(201).json(order)
  }))

  router.post('/orders/checkout', requirePermission('pos.checkout'), asyncHandler(async (req, res) => {
    const body = parse(saleBody.extend({
      payment: z.object({
        method: z.enum(['CASH', 'CARD', 'INSTAPAY', 'OTHER']),
        tendered: z.number().optional(),
        reference: z.string().optional().nullable(),
        otherLabel: z.string().optional().nullable(),
      }),
    }), req.body)
    assertBranch(req.user, body.branchId)
    const result = await checkoutOrder({
      user: req.user,
      idempotencyKey: req.get('Idempotency-Key'),
      body,
    })
    res.status(201).json(result)
  }))

  router.post('/orders/:id/cancel', requirePermission('pos.checkout'), asyncHandler(async (req, res) => {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } })
    if (!order) throw new HttpError(404, 'Order not found.')
    assertBranch(req.user, order.branchId)
    if (order.status !== 'HELD') throw new HttpError(400, 'Only a held order can be cancelled here.')
    if (order.userId !== req.user.id && !can(req.user, 'pos.void')) {
      throw new HttpError(403, 'You can only cancel orders you started.')
    }
    const updated = await prisma.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' } })
    await audit({ userId: req.user.id, action: 'CANCEL', entity: 'Order', entityId: order.id, branchId: order.branchId })
    res.json(updated)
  }))

  router.post('/orders/:id/refund', requirePermission('pos.refund'), asyncHandler(async (req, res) => {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } })
    if (!order) throw new HttpError(404, 'Order not found.')
    assertBranch(req.user, order.branchId)
    const updated = await refundOrVoid({ user: req.user, orderId: order.id, mode: 'REFUND' })
    res.json(updated)
  }))

  router.post('/orders/:id/void', requirePermission('pos.void'), asyncHandler(async (req, res) => {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } })
    if (!order) throw new HttpError(404, 'Order not found.')
    assertBranch(req.user, order.branchId)
    const updated = await refundOrVoid({ user: req.user, orderId: order.id, mode: 'VOID' })
    res.json(updated)
  }))

  router.get('/orders/:id/receipt', requirePermission('orders.view'), asyncHandler(async (req, res) => {
    const receipt = await prisma.receipt.findUnique({ where: { orderId: req.params.id }, include: { order: true } })
    if (!receipt) throw new HttpError(404, 'Receipt not found.')
    assertBranch(req.user, receipt.order.branchId)
    res.json(receipt)
  }))

  router.post('/payments/:id/verify', requirePermission('pos.refund'), asyncHandler(async (req, res) => {
    const payment = await prisma.payment.findUnique({ where: { id: req.params.id }, include: { order: true } })
    if (!payment) throw new HttpError(404, 'Payment not found.')
    assertBranch(req.user, payment.order.branchId)
    if (payment.method !== 'INSTAPAY') throw new HttpError(400, 'Only InstaPay references need a manual check.')
    const updated = await prisma.payment.update({
      where: { id: payment.id },
      data: { verificationStatus: 'VERIFIED', verifiedById: req.user.id, verifiedAt: new Date() },
    })
    await audit({ userId: req.user.id, action: 'VERIFY_PAYMENT', entity: 'Payment', entityId: payment.id, branchId: payment.order.branchId })
    res.json(updated)
  }))

  router.get('/customers', requirePermission('pos.checkout'), asyncHandler(async (req, res) => {
    const customers = await prisma.customer.findMany({
      where: req.query.search ? { name: { contains: req.query.search, mode: 'insensitive' } } : {},
      orderBy: { name: 'asc' },
      take: 20,
    })
    res.json({ data: customers })
  }))
}
