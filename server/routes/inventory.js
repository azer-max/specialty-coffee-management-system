import prisma, { Prisma } from '../lib/prisma.js'
import { asyncHandler, pageParams } from '../lib/http.js'
import { HttpError } from '../lib/errors.js'
import { parse, z } from '../lib/validate.js'
import { requirePermission } from '../middleware/auth.js'
import { assertBranch, branchWhere, can } from '../lib/access.js'
import { receiveStock, applyStockChange, ensureBalance } from '../services/inventory.js'
import { logWaste } from '../services/checkout.js'
import { audit } from '../services/audit.js'
import { roundMoney, roundQty } from '../lib/units.js'

function branchFilter(user, branchId) {
  const branch = branchWhere(user, branchId)
  return branch ? { branchId: branch } : {}
}

export function inventoryRouter(router) {
  router.get('/inventory/summary', requirePermission('inventory.view'), asyncHandler(async (req, res) => {
    const where = branchFilter(req.user, req.query.branchId)
    const [balances, movements, counts, lots] = await Promise.all([
      prisma.stockBalance.findMany({ where, include: { ingredient: true, branch: true } }),
      prisma.stockMovement.findMany({ where, orderBy: { createdAt: 'desc' }, take: 8, include: { ingredient: true, branch: true } }),
      prisma.stockCount.findMany({ where: { ...where, status: 'PENDING' }, include: { lines: true } }),
      prisma.stockLot.findMany({ where: { ...where, quantity: { gt: 0 }, expiresAt: { lte: new Date(Date.now() + 7 * 86400000) } }, include: { ingredient: true } }),
    ])
    const stockValue = roundMoney(balances.reduce((sum, row) => sum + Number(row.quantity) * Number(row.ingredient.averageUnitCost), 0))
    const low = balances.filter((row) => Number(row.quantity) > 0 && Number(row.quantity) <= Number(row.ingredient.minStock))
    const out = balances.filter((row) => Number(row.quantity) <= 0)
    res.json({
      stockValue,
      lowStock: low.length,
      outOfStock: out.length,
      expiring: lots.length,
      pendingCounts: counts.length,
      movements,
      alerts: [
        ...out.map((row) => ({ id: row.id, tone: 'danger', title: `${row.ingredient.name} is out of stock at ${row.branch.name}` })),
        ...low.map((row) => ({ id: row.id, tone: 'warning', title: `${row.ingredient.name} is low at ${row.branch.name}`, detail: `${Number(row.quantity)} ${row.ingredient.unit}` })),
        ...lots.map((lot) => ({ id: lot.id, tone: 'warning', title: `${lot.ingredient.name} expires ${new Date(lot.expiresAt).toLocaleDateString('en-GB')}` })),
      ],
    })
  }))

  router.get('/inventory/balances', requirePermission('inventory.view'), asyncHandler(async (req, res) => {
    const { page, pageSize, skip, take } = pageParams(req.query)
    const where = {
      ...branchFilter(req.user, req.query.branchId),
      ...(req.query.search ? { ingredient: { name: { contains: req.query.search, mode: 'insensitive' } } } : {}),
    }
    const [total, rows] = await Promise.all([
      prisma.stockBalance.count({ where }),
      prisma.stockBalance.findMany({
        where,
        include: { ingredient: { include: { supplier: true } }, branch: true },
        orderBy: { ingredient: { name: 'asc' } },
        skip,
        take,
      }),
    ])
    const data = rows.map((row) => {
      const quantity = Number(row.quantity)
      const status = quantity <= 0 ? 'OUT' : quantity <= Number(row.ingredient.minStock) ? 'LOW' : 'OK'
      return { ...row, status, stockValue: roundMoney(quantity * Number(row.ingredient.averageUnitCost)) }
    })
    res.json({ data, page, pageSize, total })
  }))

  router.get('/inventory/movements', requirePermission('inventory.view'), asyncHandler(async (req, res) => {
    const { page, pageSize, skip, take } = pageParams(req.query)
    const where = {
      ...branchFilter(req.user, req.query.branchId),
      ...(req.query.type ? { type: req.query.type } : {}),
      ...(req.query.ingredientId ? { ingredientId: req.query.ingredientId } : {}),
    }
    const [total, data] = await Promise.all([
      prisma.stockMovement.count({ where }),
      prisma.stockMovement.findMany({ where, include: { ingredient: true, branch: true }, orderBy: { createdAt: 'desc' }, skip, take }),
    ])
    res.json({ data, page, pageSize, total })
  }))

  router.get('/inventory/reorder', requirePermission('inventory.view'), asyncHandler(async (req, res) => {
    const where = branchFilter(req.user, req.query.branchId)
    const balances = await prisma.stockBalance.findMany({ where, include: { ingredient: { include: { supplier: true } }, branch: true } })
    const since = new Date(Date.now() - 30 * 86400000)
    const usage = await prisma.stockMovement.groupBy({
      by: ['ingredientId', 'branchId'],
      where: { type: 'SALE', createdAt: { gte: since }, ...where },
      _sum: { quantity: true },
    })
    const usageMap = new Map(usage.map((row) => [`${row.ingredientId}:${row.branchId}`, Math.abs(Number(row._sum.quantity || 0)) / 30]))
    const suggestions = balances.map((row) => {
      const daily = usageMap.get(`${row.ingredientId}:${row.branchId}`) || 0
      const lead = row.ingredient.supplier?.leadTimeDays || 3
      const suggested = Math.max(0, roundQty(daily * lead + Number(row.ingredient.safetyStock) - Number(row.quantity)))
      return {
        ingredientId: row.ingredientId,
        branchId: row.branchId,
        name: row.ingredient.name,
        branch: row.branch.name,
        unit: row.ingredient.unit,
        onHand: Number(row.quantity),
        reorderPoint: Number(row.ingredient.reorderPoint),
        suggested,
        supplierId: row.ingredient.supplierId,
        supplier: row.ingredient.supplier?.name || null,
        unitCost: Number(row.ingredient.averageUnitCost),
        needed: Number(row.quantity) <= Number(row.ingredient.reorderPoint),
      }
    }).filter((row) => row.needed)
    res.json({ data: suggestions })
  }))

  router.post('/inventory/receive', requirePermission('inventory.adjust'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      branchId: z.string(),
      ingredientId: z.string(),
      quantity: z.number().positive(),
      unitCost: z.number().min(0),
      lotNumber: z.string().optional(),
      expiresAt: z.string().optional().nullable(),
      location: z.string().optional(),
      reason: z.string().min(3, 'Enter why this stock was received.'),
    }), req.body)
    assertBranch(req.user, body.branchId)
    const movement = await prisma.$transaction((tx) => receiveStock(tx, { ...body, userId: req.user.id, referenceType: 'RECEIVE', referenceId: body.lotNumber || null }))
    await audit({ userId: req.user.id, action: 'RECEIVE', entity: 'Ingredient', entityId: body.ingredientId, branchId: body.branchId })
    res.status(201).json(movement)
  }))

  router.post('/inventory/transfer', requirePermission('inventory.adjust'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      fromBranchId: z.string(),
      toBranchId: z.string(),
      ingredientId: z.string(),
      quantity: z.number().positive(),
      reason: z.string().min(3, 'Enter a reason for the transfer.'),
    }), req.body)
    assertBranch(req.user, body.fromBranchId)
    assertBranch(req.user, body.toBranchId)
    if (body.fromBranchId === body.toBranchId) throw new HttpError(400, 'Choose two different branches.')
    await prisma.$transaction(async (tx) => {
      await ensureBalance(tx, body.ingredientId, body.toBranchId)
      const ingredient = await tx.ingredient.findUnique({ where: { id: body.ingredientId } })
      await applyStockChange(tx, {
        branchId: body.fromBranchId,
        ingredientId: body.ingredientId,
        quantityInStockUnit: -body.quantity,
        type: 'TRANSFER_OUT',
        reason: body.reason,
        referenceType: 'TRANSFER',
        referenceId: body.toBranchId,
        userId: req.user.id,
      })
      await applyStockChange(tx, {
        branchId: body.toBranchId,
        ingredientId: body.ingredientId,
        quantityInStockUnit: body.quantity,
        type: 'TRANSFER_IN',
        reason: body.reason,
        referenceType: 'TRANSFER',
        referenceId: body.fromBranchId,
        userId: req.user.id,
        unitCost: Number(ingredient.averageUnitCost),
      })
    })
    res.status(201).json({ ok: true })
  }))

  router.post('/inventory/adjust', requirePermission('inventory.adjust'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      branchId: z.string(),
      ingredientId: z.string(),
      quantity: z.number(),
      reason: z.string().min(3, 'A reason is required before stock can change.'),
    }), req.body)
    assertBranch(req.user, body.branchId)
    if (!body.quantity) throw new HttpError(400, 'Enter the quantity to add or remove.')
    const movement = await prisma.$transaction((tx) => applyStockChange(tx, {
      branchId: body.branchId,
      ingredientId: body.ingredientId,
      quantityInStockUnit: body.quantity,
      type: 'ADJUST',
      reason: body.reason,
      referenceType: 'ADJUST',
      referenceId: body.ingredientId,
      userId: req.user.id,
      allowNegative: false,
    }))
    await audit({ userId: req.user.id, action: 'ADJUST', entity: 'StockBalance', entityId: body.ingredientId, branchId: body.branchId, metadata: body })
    res.status(201).json(movement)
  }))

  router.post('/inventory/waste', requirePermission('pos.checkout'), asyncHandler(async (req, res) => {
    assertBranch(req.user, req.body.branchId)
    const log = await logWaste({ user: req.user, body: req.body })
    await audit({ userId: req.user.id, action: 'WASTE', entity: 'WasteLog', entityId: log.id, branchId: req.body.branchId })
    res.status(201).json(log)
  }))

  router.get('/inventory/counts', requirePermission('inventory.view'), asyncHandler(async (req, res) => {
    const counts = await prisma.stockCount.findMany({
      where: branchFilter(req.user, req.query.branchId),
      include: { lines: true, branch: true },
      orderBy: { createdAt: 'desc' },
      take: 30,
    })
    res.json({ data: counts })
  }))

  router.post('/inventory/count', requirePermission('inventory.adjust'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      branchId: z.string(),
      notes: z.string().optional(),
      lines: z.array(z.object({ ingredientId: z.string(), physicalQty: z.number().min(0) })).min(1),
    }), req.body)
    assertBranch(req.user, body.branchId)
    const settings = await prisma.businessSettings.findUnique({ where: { id: 'default' } })
    const count = await prisma.$transaction(async (tx) => {
      const lines = []
      let needsApproval = false
      for (const line of body.lines) {
        const balance = await tx.stockBalance.findUnique({ where: { ingredientId_branchId: { ingredientId: line.ingredientId, branchId: body.branchId } } })
        const book = Number(balance?.quantity || 0)
        const variance = roundQty(line.physicalQty - book)
        const base = Math.max(book, 1)
        if (Math.abs(variance) / base * 100 > Number(settings.varianceApprovalPercent)) needsApproval = true
        lines.push({ ingredientId: line.ingredientId, bookQty: book, physicalQty: line.physicalQty, variance })
      }
      const auto = !needsApproval || can(req.user, 'inventory.count.approve')
      const created = await tx.stockCount.create({
        data: {
          branchId: body.branchId,
          notes: body.notes || null,
          status: auto ? 'APPROVED' : 'PENDING',
          createdById: req.user.id,
          reviewedById: auto ? req.user.id : null,
          reviewedAt: auto ? new Date() : null,
          lines: { create: lines.map((line) => ({ ...line, bookQty: new Prisma.Decimal(line.bookQty), physicalQty: new Prisma.Decimal(line.physicalQty), variance: new Prisma.Decimal(line.variance) })) },
        },
        include: { lines: true },
      })
      if (auto) {
        for (const line of lines) {
          if (!line.variance) continue
          await applyStockChange(tx, {
            branchId: body.branchId,
            ingredientId: line.ingredientId,
            quantityInStockUnit: line.variance,
            type: 'COUNT',
            reason: body.notes || 'Physical count approved',
            referenceType: 'COUNT',
            referenceId: created.id,
            userId: req.user.id,
            allowNegative: line.variance < 0 ? false : true,
          })
        }
      }
      return created
    })
    res.status(201).json(count)
  }))

  router.post('/inventory/counts/:id/review', requirePermission('inventory.count.approve'), asyncHandler(async (req, res) => {
    const body = parse(z.object({ decision: z.enum(['APPROVED', 'REJECTED']) }), req.body)
    const count = await prisma.stockCount.findUnique({ where: { id: req.params.id }, include: { lines: true } })
    if (!count) throw new HttpError(404, 'Count not found.')
    assertBranch(req.user, count.branchId)
    if (count.status !== 'PENDING') throw new HttpError(400, 'This count was already reviewed.')
    if (body.decision === 'REJECTED') {
      const updated = await prisma.stockCount.update({ where: { id: count.id }, data: { status: 'REJECTED', reviewedById: req.user.id, reviewedAt: new Date() } })
      return res.json(updated)
    }
    await prisma.$transaction(async (tx) => {
      for (const line of count.lines) {
        const variance = Number(line.variance)
        if (!variance) continue
        await applyStockChange(tx, {
          branchId: count.branchId,
          ingredientId: line.ingredientId,
          quantityInStockUnit: variance,
          type: 'COUNT',
          reason: count.notes || 'Physical count approved',
          referenceType: 'COUNT',
          referenceId: count.id,
          userId: req.user.id,
          allowNegative: true,
        })
      }
      await tx.stockCount.update({ where: { id: count.id }, data: { status: 'APPROVED', reviewedById: req.user.id, reviewedAt: new Date() } })
    })
    await audit({ userId: req.user.id, action: 'COUNT_APPROVE', entity: 'StockCount', entityId: count.id, branchId: count.branchId })
    res.json({ ok: true })
  }))
}
