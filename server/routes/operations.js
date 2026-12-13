import QRCode from 'qrcode'
import prisma, { Prisma } from '../lib/prisma.js'
import { asyncHandler } from '../lib/http.js'
import { HttpError } from '../lib/errors.js'
import { parse, z } from '../lib/validate.js'
import { requirePermission } from '../middleware/auth.js'
import { assertBranch, branchWhere, can, presentEmployee } from '../lib/access.js'
import { resolvePhotoInput } from '../lib/photos.js'
import { receiveStock, ensureBalance } from '../services/inventory.js'
import { audit } from '../services/audit.js'
import { roundMoney } from '../lib/units.js'
import { zonedParts, zonedTimeToUtc } from '../lib/dates.js'

function freshness(batch, settings) {
  const green = Number(batch.greenWeightKg)
  const roasted = Number(batch.roastedWeightKg)
  const shrinkage = green ? roundMoney(((green - roasted) / green) * 100) : 0
  const ageDays = (Date.now() - new Date(batch.roastDate).getTime()) / 86400000
  const degas = settings?.freshnessDegassingDays ?? 5
  const peak = settings?.freshnessPeakDays ?? 21
  const aging = settings?.freshnessAgingDays ?? 45
  let stage = 'EXPIRED'
  if (ageDays < degas) stage = 'DEGASSING'
  else if (ageDays < degas + peak) stage = 'PEAK'
  else if (ageDays < degas + peak + aging) stage = 'AGING'
  return { shrinkage, ageDays: Math.floor(ageDays), stage }
}

export function operationsRouter(router) {
  router.get('/suppliers', requirePermission('suppliers.manage'), asyncHandler(async (req, res) => {
    const suppliers = await prisma.supplier.findMany({
      include: { ingredients: true, branches: true, purchaseOrders: { take: 5, orderBy: { createdAt: 'desc' } } },
      orderBy: { name: 'asc' },
    })
    res.json({ data: suppliers })
  }))

  router.post('/suppliers', requirePermission('suppliers.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      name: z.string().min(2),
      contactName: z.string().min(2),
      phone: z.string().min(5),
      email: z.string().email(),
      paymentTerms: z.string().min(2),
      leadTimeDays: z.number().int().min(0),
      notes: z.string().optional(),
      branchIds: z.array(z.string()).min(1),
    }), req.body)
    body.branchIds.forEach((id) => assertBranch(req.user, id))
    const supplier = await prisma.supplier.create({
      data: {
        name: body.name,
        contactName: body.contactName,
        phone: body.phone,
        email: body.email,
        paymentTerms: body.paymentTerms,
        leadTimeDays: body.leadTimeDays,
        notes: body.notes || null,
        branches: { create: body.branchIds.map((branchId) => ({ branchId })) },
      },
    })
    res.status(201).json(supplier)
  }))

  router.post('/suppliers/:id/payments', requirePermission('finance.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      amount: z.number().positive(),
      note: z.string().min(3, 'Note the payment you already made.'),
      paidOn: z.string(),
    }), req.body)
    const payment = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.update({
        where: { id: req.params.id },
        data: { balance: { decrement: body.amount } },
      })
      return tx.supplierPayment.create({
        data: {
          supplierId: supplier.id,
          amount: body.amount,
          note: body.note,
          paidOn: new Date(body.paidOn),
          createdById: req.user.id,
        },
      })
    })
    res.status(201).json(payment)
  }))

  router.get('/purchase-orders', requirePermission('suppliers.manage'), asyncHandler(async (req, res) => {
    const branch = branchWhere(req.user, req.query.branchId)
    const orders = await prisma.purchaseOrder.findMany({
      where: branch ? { branchId: branch } : {},
      include: { supplier: true, branch: true, items: { include: { ingredient: true } }, receipts: true },
      orderBy: { createdAt: 'desc' },
    })
    res.json({ data: orders })
  }))

  router.post('/purchase-orders', requirePermission('suppliers.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      supplierId: z.string(),
      branchId: z.string(),
      notes: z.string().optional(),
      items: z.array(z.object({
        ingredientId: z.string(),
        quantity: z.number().positive(),
        unitCost: z.number().min(0),
      })).min(1, 'Add at least one ingredient.'),
    }), req.body)
    assertBranch(req.user, body.branchId)
    const count = await prisma.purchaseOrder.count()
    const order = await prisma.purchaseOrder.create({
      data: {
        number: `PO-${String(count + 1).padStart(4, '0')}`,
        supplierId: body.supplierId,
        branchId: body.branchId,
        notes: body.notes || null,
        createdById: req.user.id,
        status: 'DRAFT',
        items: { create: body.items },
      },
      include: { items: true },
    })
    res.status(201).json(order)
  }))

  router.post('/purchase-orders/:id/approve', requirePermission('purchasing.approve'), asyncHandler(async (req, res) => {
    const order = await prisma.purchaseOrder.findUnique({ where: { id: req.params.id } })
    if (!order) throw new HttpError(404, 'Purchase order not found.')
    assertBranch(req.user, order.branchId)
    if (order.status !== 'DRAFT') throw new HttpError(400, 'Only a draft can be approved.')
    const updated = await prisma.purchaseOrder.update({
      where: { id: order.id },
      data: { status: 'APPROVED', approvedById: req.user.id, approvedAt: new Date() },
    })
    await audit({ userId: req.user.id, action: 'APPROVE_PO', entity: 'PurchaseOrder', entityId: order.id, branchId: order.branchId })
    res.json(updated)
  }))

  router.post('/purchase-orders/:id/receive', requirePermission('inventory.adjust'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      notes: z.string().optional(),
      lines: z.array(z.object({
        itemId: z.string(),
        receivedQty: z.number().min(0),
        damagedQty: z.number().min(0).optional(),
        shortageNote: z.string().optional().nullable(),
        expiresAt: z.string().optional().nullable(),
      })).min(1),
    }), req.body)
    const order = await prisma.purchaseOrder.findUnique({ where: { id: req.params.id }, include: { items: true } })
    if (!order) throw new HttpError(404, 'Purchase order not found.')
    assertBranch(req.user, order.branchId)
    if (!['APPROVED', 'PARTIAL'].includes(order.status)) {
      throw new HttpError(400, 'Approve the purchase order before recording a delivery.')
    }
    const updated = await prisma.$transaction(async (tx) => {
      for (const line of body.lines) {
        const item = order.items.find((row) => row.id === line.itemId)
        if (!item) throw new HttpError(400, 'A delivery line does not match this order.')
        const received = Number(line.receivedQty)
        const damaged = Number(line.damagedQty || 0)
        if (received > 0) {
          await ensureBalance(tx, item.ingredientId, order.branchId)
          await receiveStock(tx, {
            branchId: order.branchId,
            ingredientId: item.ingredientId,
            quantity: received,
            unitCost: Number(item.unitCost),
            lotNumber: `${order.number}-${item.id.slice(-4)}`,
            expiresAt: line.expiresAt,
            reason: `Delivery ${order.number}`,
            referenceType: 'PURCHASE_ORDER',
            referenceId: order.id,
            userId: req.user.id,
          })
          await tx.supplier.update({
            where: { id: order.supplierId },
            data: { balance: { increment: received * Number(item.unitCost) } },
          })
        }
        await tx.purchaseOrderItem.update({
          where: { id: item.id },
          data: {
            receivedQty: { increment: received },
            damagedQty: { increment: damaged },
            shortageNote: line.shortageNote || item.shortageNote,
          },
        })
      }
      const items = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId: order.id } })
      const complete = items.every((item) => Number(item.receivedQty) + Number(item.damagedQty) >= Number(item.quantity))
      await tx.goodsReceipt.create({
        data: { purchaseOrderId: order.id, notes: body.notes || null, receivedById: req.user.id, lines: body.lines },
      })
      return tx.purchaseOrder.update({
        where: { id: order.id },
        data: { status: complete ? 'RECEIVED' : 'PARTIAL' },
        include: { items: true },
      })
    })
    res.json(updated)
  }))

  router.get('/expenses', requirePermission('finance.view'), asyncHandler(async (req, res) => {
    const branch = branchWhere(req.user, req.query.branchId)
    const expenses = await prisma.expense.findMany({
      where: {
        ...(branch ? { branchId: branch } : {}),
        ...(req.query.from && req.query.to ? { incurredOn: { gte: new Date(req.query.from), lt: new Date(req.query.to) } } : {}),
      },
      include: { branch: true },
      orderBy: { incurredOn: 'desc' },
    })
    res.json({ data: expenses })
  }))

  router.post('/expenses', requirePermission('finance.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      branchId: z.string(),
      category: z.string().min(2),
      amount: z.number().positive(),
      incurredOn: z.string(),
      description: z.string().min(3),
      paymentMethod: z.string().min(2),
    }), req.body)
    assertBranch(req.user, body.branchId)
    const expense = await prisma.expense.create({
      data: { ...body, incurredOn: new Date(body.incurredOn), createdById: req.user.id },
    })
    res.status(201).json(expense)
  }))

  router.get('/targets', requirePermission('reports.view'), asyncHandler(async (req, res) => {
    const branch = branchWhere(req.user, req.query.branchId)
    const targets = await prisma.salesTarget.findMany({
      where: branch ? { branchId: branch } : {},
      include: { branch: true, employee: true },
      orderBy: { startDate: 'desc' },
    })
    const orders = await prisma.order.findMany({
      where: { status: 'COMPLETED', ...(branch ? { branchId: branch } : {}) },
      include: { items: { include: { product: { include: { category: true } } } } },
    })
    const data = targets.map((target) => {
      const actualOrders = orders.filter((order) => order.branchId === target.branchId && new Date(order.completedAt) >= new Date(target.startDate) && new Date(order.completedAt) < new Date(target.endDate))
      let actual = actualOrders.reduce((sum, order) => sum + Number(order.subtotal) - Number(order.discount), 0)
      if (target.scope === 'RETAIL') {
        actual = actualOrders.reduce((sum, order) => sum + order.items.filter((item) => item.product?.category?.slug === 'retail-beans').reduce((inner, item) => inner + item.quantity, 0), 0)
      }
      if (target.scope === 'EMPLOYEE' && target.employee?.userId) {
        actual = actualOrders.filter((order) => order.userId === target.employee.userId).reduce((sum, order) => sum + Number(order.subtotal) - Number(order.discount), 0)
      }
      return {
        ...target,
        employee: target.employee ? presentEmployee(target.employee, req.user) : null,
        actual: roundMoney(actual),
        progress: Number(target.amount) ? Math.min(100, (actual / Number(target.amount)) * 100) : 0,
      }
    })
    res.json({ data })
  }))

  router.get('/targets/pace', requirePermission('reports.view'), asyncHandler(async (req, res) => {
    const branchId = assertBranch(req.user, req.query.branchId)
    const settings = await prisma.businessSettings.findUnique({ where: { id: 'default' } })
    const parts = zonedParts(new Date())
    const from = zonedTimeToUtc(parts.year, parts.month, parts.day, 0, 0, 0)
    const to = zonedTimeToUtc(parts.year, parts.month, parts.day + 1, 0, 0, 0)
    const target = await prisma.salesTarget.findFirst({
      where: { branchId, scope: 'BRANCH', period: 'DAILY', startDate: { lte: new Date() }, endDate: { gt: new Date() } },
    })
    const orders = await prisma.order.findMany({ where: { branchId, status: 'COMPLETED', completedAt: { gte: from, lt: to } } })
    const sales = roundMoney(orders.reduce((sum, order) => sum + Number(order.subtotal) - Number(order.discount), 0))
    const amount = Number(target?.amount || 0)
    const remaining = roundMoney(Math.max(0, amount - sales))
    const shift = await prisma.shift.findFirst({
      where: { branchId, startsAt: { lte: new Date() }, endsAt: { gte: new Date() } },
      orderBy: { startsAt: 'asc' },
    })
    const end = shift ? new Date(shift.endsAt) : zonedTimeToUtc(parts.year, parts.month, parts.day, 23, 0, 0)
    const hoursLeft = Math.max(0.25, (end - new Date()) / 36e5)
    const onDuty = await prisma.attendance.count({ where: { branchId, clockOut: null } })
    const pace = roundMoney(remaining / hoursLeft)
    const redistribution = settings?.targetRedistribution === 'even_remaining_hours' && onDuty
      ? { rule: 'even_remaining_hours', perPerson: roundMoney(remaining / onDuty), label: 'Remaining target split evenly across people clocked in' }
      : null
    res.json({ sales, target: amount, remaining, hoursLeft: roundMoney(hoursLeft), suggestedPacePerHour: pace, behind: sales < amount, redistribution })
  }))

  router.post('/targets', requirePermission('targets.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      branchId: z.string(),
      employeeId: z.string().optional().nullable(),
      scope: z.enum(['BRANCH', 'EMPLOYEE', 'RETAIL', 'UPSELL']),
      period: z.enum(['DAILY', 'MONTHLY']),
      amount: z.number().positive(),
      startDate: z.string(),
      endDate: z.string(),
      bonusTiers: z.array(z.object({ thresholdPercent: z.number(), bonusAmount: z.number() })).optional(),
      notes: z.string().optional(),
    }), req.body)
    assertBranch(req.user, body.branchId)
    const target = await prisma.salesTarget.create({
      data: {
        ...body,
        startDate: new Date(body.startDate),
        endDate: new Date(body.endDate),
        bonusTiers: body.bonusTiers || undefined,
        employeeId: body.employeeId || null,
      },
    })
    res.status(201).json(target)
  }))

  router.get('/equipment', requirePermission('equipment.manage'), asyncHandler(async (req, res) => {
    const branch = branchWhere(req.user, req.query.branchId)
    const equipment = await prisma.equipment.findMany({
      where: branch ? { branchId: branch } : {},
      include: { branch: true, logs: { orderBy: { performedAt: 'desc' }, take: 5 } },
      orderBy: { name: 'asc' },
    })
    res.json({ data: equipment })
  }))

  router.post('/equipment', requirePermission('equipment.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      assetCode: z.string().min(2),
      name: z.string().min(2),
      nameAr: z.string().min(2),
      type: z.string().min(2),
      branchId: z.string(),
      photoUrl: z.string().optional().nullable(),
      purchaseDate: z.string().optional().nullable(),
      warrantyUntil: z.string().optional().nullable(),
      nextMaintenance: z.string().optional().nullable(),
      serviceProvider: z.string().optional().nullable(),
      status: z.string().optional(),
      usageUnit: z.string().optional().nullable(),
      notes: z.string().optional().nullable(),
    }), req.body)
    assertBranch(req.user, body.branchId)
    const { photoUrl: photoInput, ...rest } = body
    const photoUrl = photoInput ? resolvePhotoInput(photoInput) : null
    const asset = await prisma.equipment.create({
      data: {
        ...rest,
        photoUrl,
        purchaseDate: rest.purchaseDate ? new Date(rest.purchaseDate) : null,
        warrantyUntil: rest.warrantyUntil ? new Date(rest.warrantyUntil) : null,
        nextMaintenance: rest.nextMaintenance ? new Date(rest.nextMaintenance) : null,
      },
    })
    res.status(201).json(asset)
  }))

  router.patch('/equipment/:id', requirePermission('equipment.manage'), asyncHandler(async (req, res) => {
    const existing = await prisma.equipment.findUnique({ where: { id: req.params.id } })
    if (!existing) throw new HttpError(404, 'Equipment not found.')
    assertBranch(req.user, existing.branchId)
    const body = parse(z.object({
      name: z.string().min(2).optional(),
      nameAr: z.string().min(2).optional(),
      type: z.string().optional(),
      photoUrl: z.string().optional().nullable(),
      status: z.string().optional(),
      nextMaintenance: z.string().optional().nullable(),
      serviceProvider: z.string().optional().nullable(),
      notes: z.string().optional().nullable(),
    }), req.body)
    const { photoUrl: photoInput, nextMaintenance, ...rest } = body
    const photoUrl = photoInput === undefined ? undefined : resolvePhotoInput(photoInput)
    const asset = await prisma.equipment.update({
      where: { id: existing.id },
      data: {
        ...rest,
        ...(photoUrl !== undefined ? { photoUrl } : {}),
        ...(nextMaintenance !== undefined ? { nextMaintenance: nextMaintenance ? new Date(nextMaintenance) : null } : {}),
      },
    })
    res.json(asset)
  }))

  router.post('/equipment/:id/logs', requirePermission('equipment.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      kind: z.enum(['CLEANING', 'MAINTENANCE', 'USAGE']),
      notes: z.string().min(3),
      usageCount: z.number().int().min(0).optional(),
      nextMaintenance: z.string().optional().nullable(),
    }), req.body)
    const asset = await prisma.equipment.findUnique({ where: { id: req.params.id } })
    if (!asset) throw new HttpError(404, 'Equipment not found.')
    assertBranch(req.user, asset.branchId)
    const log = await prisma.maintenanceLog.create({
      data: { equipmentId: asset.id, kind: body.kind, notes: body.notes, performedById: req.user.id },
    })
    await prisma.equipment.update({
      where: { id: asset.id },
      data: {
        ...(body.usageCount != null ? { usageCount: body.usageCount } : {}),
        ...(body.nextMaintenance ? { nextMaintenance: new Date(body.nextMaintenance) } : {}),
      },
    })
    res.status(201).json(log)
  }))

  router.get('/green-coffee', requirePermission('roastery.manage'), asyncHandler(async (req, res) => {
    const lots = await prisma.greenCoffee.findMany({ include: { supplier: true, batches: true }, orderBy: { lotNumber: 'asc' } })
    res.json({ data: lots })
  }))

  router.post('/green-coffee', requirePermission('roastery.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      lotNumber: z.string().min(2),
      originCountry: z.string().min(2),
      farm: z.string().min(2),
      process: z.string().min(2),
      variety: z.string().min(2),
      altitude: z.string().min(1),
      supplierId: z.string().optional().nullable(),
      weightKg: z.number().positive(),
      costPerKg: z.number().min(0),
      notes: z.string().optional(),
    }), req.body)
    const lot = await prisma.greenCoffee.create({ data: { ...body, supplierId: body.supplierId || null } })
    res.status(201).json(lot)
  }))

  router.get('/roast-batches', requirePermission('roastery.manage'), asyncHandler(async (req, res) => {
    const settings = await prisma.businessSettings.findUnique({ where: { id: 'default' } })
    const branch = branchWhere(req.user, req.query.branchId)
    const batches = await prisma.roastBatch.findMany({
      where: branch ? { branchId: branch } : {},
      include: { greenCoffee: true, branch: true },
      orderBy: { roastDate: 'desc' },
    })
    res.json({ data: batches.map((batch) => ({ ...batch, ...freshness(batch, settings) })) })
  }))

  router.post('/roast-batches', requirePermission('roastery.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      code: z.string().min(2),
      greenCoffeeId: z.string(),
      greenWeightKg: z.number().positive(),
      roastedWeightKg: z.number().positive(),
      roastDate: z.string(),
      profile: z.string().min(2),
      operatorName: z.string().min(2),
      qualityNotes: z.string().optional(),
      branchId: z.string(),
      restricted: z.boolean().optional(),
    }), req.body)
    assertBranch(req.user, body.branchId)
    if (body.roastedWeightKg > body.greenWeightKg) throw new HttpError(400, 'Roasted weight cannot be higher than green weight.')
    const green = await prisma.greenCoffee.findUnique({ where: { id: body.greenCoffeeId } })
    if (!green || Number(green.weightKg) < body.greenWeightKg) throw new HttpError(400, 'Not enough green coffee in this lot.')
    const batch = await prisma.$transaction(async (tx) => {
      await tx.greenCoffee.update({ where: { id: green.id }, data: { weightKg: { decrement: body.greenWeightKg } } })
      return tx.roastBatch.create({ data: { ...body, roastDate: new Date(body.roastDate), restricted: Boolean(body.restricted) } })
    })
    res.status(201).json(batch)
  }))

  router.get('/roast-batches/:id/label', requirePermission('roastery.manage'), asyncHandler(async (req, res) => {
    const settings = await prisma.businessSettings.findUnique({ where: { id: 'default' } })
    const batch = await prisma.roastBatch.findUnique({ where: { id: req.params.id }, include: { greenCoffee: true, branch: true } })
    if (!batch) throw new HttpError(404, 'Roast batch not found.')
    const qrDataUrl = await QRCode.toDataURL(batch.code, { margin: 1, width: 240 })
    res.json({ ...batch, ...freshness(batch, settings), qrDataUrl, businessName: settings.businessName })
  }))

  router.get('/settings', requirePermission('dashboard.view'), asyncHandler(async (req, res) => {
    const settings = await prisma.businessSettings.findUnique({ where: { id: 'default' } })
    const roles = can(req.user, 'settings.manage')
      ? await prisma.role.findMany({ include: { permissions: { include: { permission: true } } } })
      : []
    const permissions = can(req.user, 'settings.manage') ? await prisma.permission.findMany({ orderBy: { key: 'asc' } }) : []
    res.json({ settings, roles, permissions })
  }))

  router.patch('/settings', requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      businessName: z.string().min(2).optional(),
      businessNameAr: z.string().min(2).optional(),
      currency: z.string().min(3).optional(),
      taxRate: z.number().min(0).max(1).optional(),
      taxName: z.string().optional(),
      maxDiscountPercent: z.number().min(0).max(100).optional(),
      varianceApprovalPercent: z.number().min(0).max(100).optional(),
      freshnessDegassingDays: z.number().int().min(0).optional(),
      freshnessPeakDays: z.number().int().min(1).optional(),
      freshnessAgingDays: z.number().int().min(1).optional(),
      blockExpiredSales: z.boolean().optional(),
      allowNegativeStock: z.boolean().optional(),
      targetRedistribution: z.enum(['none', 'even_remaining_hours']).optional(),
      paymentMethods: z.array(z.enum(['CASH', 'CARD', 'INSTAPAY', 'OTHER'])).min(1).optional(),
    }), req.body)
    const settings = await prisma.businessSettings.update({ where: { id: 'default' }, data: body })
    await audit({ userId: req.user.id, action: 'UPDATE_SETTINGS', entity: 'BusinessSettings', entityId: 'default', metadata: body })
    res.json(settings)
  }))

  router.put('/roles/:key/permissions', requirePermission('settings.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({ permissionKeys: z.array(z.string()) }), req.body)
    const role = await prisma.role.findUnique({ where: { key: req.params.key } })
    if (!role) throw new HttpError(404, 'Role not found.')
    if (role.key === 'SUPER_ADMIN' && !body.permissionKeys.includes('settings.manage')) {
      throw new HttpError(400, 'The super admin must keep settings access.')
    }
    const permissions = await prisma.permission.findMany({ where: { key: { in: body.permissionKeys } } })
    await prisma.$transaction([
      prisma.rolePermission.deleteMany({ where: { roleId: role.id } }),
      prisma.rolePermission.createMany({ data: permissions.map((permission) => ({ roleId: role.id, permissionId: permission.id })) }),
    ])
    await audit({ userId: req.user.id, action: 'UPDATE_ROLE', entity: 'Role', entityId: role.id, metadata: body })
    res.json({ ok: true })
  }))

  router.get('/cash-reconciliations', requirePermission('finance.view'), asyncHandler(async (req, res) => {
    const branch = branchWhere(req.user, req.query.branchId)
    const rows = await prisma.cashReconciliation.findMany({
      where: branch ? { branchId: branch } : {},
      include: { branch: true },
      orderBy: { businessDate: 'desc' },
      take: 30,
    })
    res.json({ data: rows })
  }))

  router.post('/cash-reconciliations', requirePermission('finance.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      branchId: z.string(),
      businessDate: z.string(),
      openingFloat: z.number().min(0),
      countedCash: z.number().min(0),
      notes: z.string().optional(),
    }), req.body)
    assertBranch(req.user, body.branchId)
    const start = new Date(body.businessDate)
    const end = new Date(start.getTime() + 86400000)
    const payments = await prisma.payment.findMany({
      where: { method: 'CASH', order: { branchId: body.branchId, status: 'COMPLETED', completedAt: { gte: start, lt: end } } },
    })
    const cashSales = payments.reduce((sum, payment) => sum + Number(payment.amount), 0)
    const expected = roundMoney(body.openingFloat + cashSales)
    const variance = roundMoney(body.countedCash - expected)
    const row = await prisma.cashReconciliation.create({
      data: {
        branchId: body.branchId,
        userId: req.user.id,
        businessDate: start,
        openingFloat: body.openingFloat,
        expectedCash: expected,
        countedCash: body.countedCash,
        variance,
        notes: body.notes || null,
      },
    })
    res.status(201).json(row)
  }))
}

export { freshness }
