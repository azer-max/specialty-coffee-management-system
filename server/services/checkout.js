import crypto from 'crypto'
import prisma, { Prisma } from '../lib/prisma.js'
import { HttpError, isUniqueError } from '../lib/errors.js'
import { dateKey } from '../lib/dates.js'
import { roundMoney } from '../lib/units.js'
import { can } from '../lib/access.js'
import { explodeUsage, netUsage } from './pricing.js'
import { applyStockChange, restoreSale } from './inventory.js'
import { audit } from './audit.js'

function hashBody(body) {
  return crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex')
}

function money(value) {
  return new Prisma.Decimal(roundMoney(value).toFixed(2))
}

async function nextOrderNumber(tx, branch, soldAt) {
  const key = dateKey(soldAt, branch.timezone || 'Africa/Cairo')
  const existing = await tx.orderSequence.findUnique({
    where: { branchId_dateKey: { branchId: branch.id, dateKey: key } },
  })
  const value = (existing?.value || 0) + 1
  await tx.orderSequence.upsert({
    where: { branchId_dateKey: { branchId: branch.id, dateKey: key } },
    update: { value },
    create: { branchId: branch.id, dateKey: key, value },
  })
  return `${branch.code}-${key}-${String(value).padStart(4, '0')}`
}

async function loadCatalog(tx, productIds) {
  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    include: {
      category: true,
      sizes: true,
      branches: true,
      roastBatch: true,
      modifierGroups: {
        include: {
          group: { include: { options: { include: { deltas: true } } } },
        },
      },
      recipe: { include: { revisions: { where: { isCurrent: true }, include: { items: true } } } },
    },
  })
  return new Map(products.map((product) => [product.id, product]))
}

function freshnessStage(batch, settings, at) {
  if (!batch) return null
  const days = (at.getTime() - new Date(batch.roastDate).getTime()) / 86400000
  if (days < settings.freshnessDegassingDays) return 'DEGASSING'
  if (days < settings.freshnessDegassingDays + settings.freshnessPeakDays) return 'PEAK'
  if (days < settings.freshnessDegassingDays + settings.freshnessPeakDays + settings.freshnessAgingDays) return 'AGING'
  return 'EXPIRED'
}

function priceProduct(product, branchId, size, options) {
  const branchPrice = product.branches.find((row) => row.branchId === branchId)?.price
  const base = branchPrice != null ? Number(branchPrice) : Number(product.price)
  const sizeDelta = size ? Number(size.priceDelta) : 0
  const modifierDelta = options.reduce((sum, option) => sum + Number(option.priceDelta), 0)
  return roundMoney(base + sizeDelta + modifierDelta)
}

export async function buildPricedItems(tx, { branchId, items, orderType, settings, soldAt }) {
  const catalog = await loadCatalog(tx, items.map((item) => item.productId))
  const ingredientIds = new Set()
  for (const product of catalog.values()) {
    const revision = product.recipe?.revisions?.[0]
    for (const item of revision?.items || []) ingredientIds.add(item.ingredientId)
    for (const link of product.modifierGroups) {
      for (const option of link.group.options) {
        for (const delta of option.deltas) ingredientIds.add(delta.ingredientId)
      }
    }
  }
  const ingredients = await tx.ingredient.findMany({ where: { id: { in: [...ingredientIds] } } })
  const ingredientsById = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]))
  const priced = []

  for (const input of items) {
    const product = catalog.get(input.productId)
    if (!product || !product.active) throw new HttpError(400, 'One of the products is no longer available.')
    const availability = product.branches.find((row) => row.branchId === branchId)
    if (availability && !availability.available) {
      throw new HttpError(400, `${product.name} is not sold at this branch.`)
    }
    const stage = freshnessStage(product.roastBatch, settings, soldAt)
    if (product.roastBatch?.restricted || (stage === 'EXPIRED' && settings.blockExpiredSales)) {
      throw new HttpError(409, `${product.name} is blocked by the freshness rule and cannot be sold.`)
    }
    const size = product.sizes.find((row) => row.key === input.sizeKey) || product.sizes.find((row) => row.isDefault) || null
    if (product.sizes.length && input.sizeKey && !product.sizes.some((row) => row.key === input.sizeKey)) {
      throw new HttpError(400, `Choose a valid size for ${product.name}.`)
    }
    const optionIds = new Set(input.modifierOptionIds || [])
    const selected = []
    for (const link of product.modifierGroups) {
      const chosen = link.group.options.filter((option) => optionIds.has(option.id))
      if (link.group.required && chosen.length === 0) {
        throw new HttpError(400, `Choose ${link.group.name} for ${product.name}.`)
      }
      selected.push(...chosen)
    }
    const quantity = Number(input.quantity)
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new HttpError(400, 'Quantity must be between 1 and 99.')
    }
    const unitPrice = priceProduct(product, branchId, size, selected)
    const revision = product.recipe?.revisions?.[0] || null
    const buckets = explodeUsage({
      items: revision?.items || [],
      sizeFactor: size ? Number(size.factor) : 1,
      modifierDeltas: selected.flatMap((option) => option.deltas),
      orderType,
      quantity,
    })
    const usage = product.tracksRecipe ? netUsage(buckets, ingredientsById) : []
    const unitCost = quantity ? roundMoney(usage.reduce((sum, line) => sum + line.cost, 0) / quantity) : 0
    priced.push({
      product,
      size,
      selected,
      quantity,
      unitPrice,
      unitCost,
      lineTotal: roundMoney(unitPrice * quantity),
      revision,
      usage,
      notes: input.notes || null,
    })
  }

  const combined = new Map()
  for (const line of priced) {
    for (const usage of line.usage) {
      const current = combined.get(usage.ingredient.id) || { ingredient: usage.ingredient, quantity: 0, unitCost: usage.unitCost }
      current.quantity = Math.round((current.quantity + usage.quantity) * 1000) / 1000
      combined.set(usage.ingredient.id, current)
    }
  }
  return { priced, combined: [...combined.values()] }
}

function presentOrder(order) {
  return order
}

export async function checkoutOrder({ user, idempotencyKey, body, soldAt }) {
  if (!idempotencyKey || idempotencyKey.length < 8) {
    throw new HttpError(400, 'A checkout reference is required so the sale is not charged twice.')
  }
  const requestHash = hashBody(body)
  const existing = await prisma.idempotencyRecord.findUnique({ where: { key: idempotencyKey } })
  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw new HttpError(409, 'This checkout reference was already used for a different sale.')
    }
    if (existing.response) return existing.response
    throw new HttpError(409, 'This checkout is already being processed.')
  }

  try {
    const response = await prisma.$transaction(async (tx) => {
      await tx.idempotencyRecord.create({
        data: { key: idempotencyKey, userId: user.id, requestHash },
      })
      const settings = await tx.businessSettings.findUnique({ where: { id: 'default' } })
      if (!settings) throw new HttpError(500, 'Business settings are not ready.')
      const branch = await tx.branch.findUnique({ where: { id: body.branchId } })
      if (!branch || !branch.active) throw new HttpError(400, 'This branch is not open for sales.')
      const when = soldAt ? new Date(soldAt) : new Date()
      const orderType = body.orderType === 'TAKEAWAY' ? 'TAKEAWAY' : 'DINE_IN'
      const { priced, combined } = await buildPricedItems(tx, {
        branchId: branch.id,
        items: body.items,
        orderType,
        settings,
        soldAt: when,
      })
      if (!priced.length) throw new HttpError(400, 'Add at least one product.')

      const subtotal = roundMoney(priced.reduce((sum, line) => sum + line.lineTotal, 0))
      const discount = roundMoney(body.discount || 0)
      if (discount < 0 || discount > subtotal) throw new HttpError(400, 'Discount cannot be larger than the sale.')
      const maxDiscount = subtotal * (Number(settings.maxDiscountPercent) / 100)
      if (discount > 0) {
        if (!can(user, 'pos.discount')) throw new HttpError(403, 'You cannot apply a discount.')
        if (discount - maxDiscount > 0.001) {
          throw new HttpError(400, `The largest discount allowed is ${roundMoney(maxDiscount)} EGP.`)
        }
      }
      let tax = 0
      for (const line of priced) {
        const share = subtotal ? line.lineTotal / subtotal : 0
        const taxable = line.lineTotal - discount * share
        if (!line.product.taxExempt) tax += taxable * Number(branch.taxRate || settings.taxRate)
      }
      tax = roundMoney(tax)
      const total = roundMoney(subtotal - discount + tax)
      const cogs = roundMoney(priced.reduce((sum, line) => sum + line.unitCost * line.quantity, 0))

      const method = body.payment.method
      const enabled = settings.paymentMethods || []
      if (!enabled.includes(method)) throw new HttpError(400, 'This payment method is turned off.')
      let tendered = null
      let changeDue = null
      if (method === 'CASH') {
        tendered = roundMoney(body.payment.tendered ?? total)
        if (tendered + 0.001 < total) throw new HttpError(400, 'Cash received is less than the total.')
        changeDue = roundMoney(tendered - total)
      }
      if (method === 'INSTAPAY' && (!body.payment.reference || String(body.payment.reference).trim().length < 4)) {
        throw new HttpError(400, 'Enter the InstaPay reference so the payment can be checked.')
      }

      for (const usage of combined) {
        await applyStockChange(tx, {
          branchId: branch.id,
          ingredientId: usage.ingredient.id,
          quantityInStockUnit: -usage.quantity,
          type: 'SALE',
          reason: 'Recipe deduction for a completed sale',
          referenceType: 'ORDER',
          referenceId: idempotencyKey,
          userId: user.id,
          unitCost: usage.unitCost,
          allowNegative: settings.allowNegativeStock,
        })
      }

      let customerId = body.customerId || null
      if (!customerId && body.customerName) {
        const customer = await tx.customer.create({
          data: { name: body.customerName, phone: body.customerPhone || null },
        })
        customerId = customer.id
      }
      const attendance = await tx.attendance.findFirst({
        where: { branchId: branch.id, clockOut: null, employee: { userId: user.id } },
        orderBy: { clockIn: 'desc' },
      })
      const held = body.heldOrderId
        ? await tx.order.findUnique({ where: { id: body.heldOrderId } })
        : null
      if (body.heldOrderId && (!held || held.status !== 'HELD')) {
        throw new HttpError(400, 'The held order is no longer open.')
      }
      const number = held?.number || await nextOrderNumber(tx, branch, when)
      const orderData = {
        number,
        branchId: branch.id,
        userId: user.id,
        attendanceId: attendance?.id || null,
        customerId,
        terminalId: body.terminalId || null,
        status: 'COMPLETED',
        orderType,
        subtotal: money(subtotal),
        discount: money(discount),
        tax: money(tax),
        total: money(total),
        cogs: money(cogs),
        notes: body.notes || null,
        idempotencyKey,
        completedAt: when,
        createdAt: when,
        items: {
          create: priced.map((line) => ({
            productId: line.product.id,
            name: line.product.name,
            sizeKey: line.size?.key || null,
            sizeName: line.size?.name || null,
            modifiers: line.selected.map((option) => ({
              id: option.id,
              name: option.name,
              nameAr: option.nameAr,
              priceDelta: Number(option.priceDelta),
            })),
            quantity: line.quantity,
            unitPrice: money(line.unitPrice),
            unitCostSnapshot: new Prisma.Decimal(line.unitCost.toFixed(4)),
            lineTotal: money(line.lineTotal),
            recipeRevisionId: line.revision?.id || null,
            notes: line.notes,
          })),
        },
        payments: {
          create: {
            method,
            amount: money(total),
            tendered: tendered == null ? null : money(tendered),
            changeDue: changeDue == null ? null : money(changeDue),
            reference: body.payment.reference || body.payment.otherLabel || null,
            verificationStatus: method === 'INSTAPAY' ? 'PENDING' : 'NOT_REQUIRED',
          },
        },
      }

      let order
      if (held) {
        await tx.orderItem.deleteMany({ where: { orderId: held.id } })
        await tx.payment.deleteMany({ where: { orderId: held.id } })
        order = await tx.order.update({
          where: { id: held.id },
          data: orderData,
          include: { items: true, payments: true, branch: true, user: { select: { id: true, name: true } } },
        })
      } else {
        order = await tx.order.create({
          data: orderData,
          include: { items: true, payments: true, branch: true, user: { select: { id: true, name: true } } },
        })
      }

      await tx.stockMovement.updateMany({
        where: { referenceType: 'ORDER', referenceId: idempotencyKey },
        data: { referenceId: order.id },
      })

      if (customerId) {
        const points = Math.floor(total * Number(settings.pointsPerCurrency))
        if (points) {
          await tx.customer.update({
            where: { id: customerId },
            data: { loyaltyPoints: { increment: points } },
          })
        }
      }

      const receipt = await tx.receipt.create({
        data: {
          orderId: order.id,
          number: `R-${number}`,
          payload: {
            businessName: settings.businessName,
            branch: { name: branch.name, address: branch.address, phone: branch.phone },
            number,
            cashier: user.name,
            items: priced.map((line) => ({
              name: line.product.name,
              nameAr: line.product.nameAr,
              quantity: line.quantity,
              size: line.size?.name || null,
              modifiers: line.selected.map((option) => option.name),
              unitPrice: line.unitPrice,
              lineTotal: line.lineTotal,
            })),
            subtotal,
            discount,
            tax,
            taxName: settings.taxName,
            taxRate: Number(branch.taxRate),
            total,
            currency: branch.currency || settings.currency,
            paymentMethod: method,
            reference: body.payment.reference || null,
            tendered,
            changeDue,
            orderType,
            createdAt: when.toISOString(),
            note: 'Demonstration receipt. This is not an Egyptian Tax Authority e-receipt.',
          },
        },
      })

      const payload = JSON.parse(JSON.stringify({ order, receipt, changeDue, tendered }))
      await tx.idempotencyRecord.update({
        where: { key: idempotencyKey },
        data: { orderId: order.id, response: payload },
      })
      return payload
    }, { timeout: 20000 })
    return response
  } catch (error) {
    if (isUniqueError(error)) {
      const raced = await prisma.idempotencyRecord.findUnique({ where: { key: idempotencyKey } })
      if (raced?.response && raced.requestHash === requestHash) return raced.response
      if (raced && raced.requestHash !== requestHash) {
        throw new HttpError(409, 'This checkout reference was already used for a different sale.')
      }
    }
    throw error
  }
}

export async function refundOrVoid({ user, orderId, mode }) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { payments: true, items: true, receipt: true, branch: true, user: { select: { id: true, name: true } } },
  })
  if (!order) throw new HttpError(404, 'Order not found.')
  if (order.status !== 'COMPLETED') {
    throw new HttpError(400, 'Only a completed sale can be refunded or voided.')
  }
  const permission = mode === 'REFUND' ? 'pos.refund' : 'pos.void'
  if (!can(user, permission)) throw new HttpError(403, 'You do not have permission for this action.')

  const updated = await prisma.$transaction(async (tx) => {
    const current = await tx.order.findUnique({ where: { id: orderId } })
    if (current.status !== 'COMPLETED') return tx.order.findUnique({ where: { id: orderId }, include: { payments: true, items: true, receipt: true } })
    await restoreSale(tx, current, user.id, mode)
    const status = mode === 'REFUND' ? 'REFUNDED' : 'VOIDED'
    return tx.order.update({
      where: { id: orderId },
      data: {
        status,
        payments: mode === 'REFUND' ? { create: { method: 'REFUND', amount: current.total, verificationStatus: 'NOT_REQUIRED' } } : undefined,
      },
      include: { payments: true, items: true, receipt: true, branch: true },
    })
  })
  await audit({
    userId: user.id,
    action: mode,
    entity: 'Order',
    entityId: orderId,
    branchId: order.branchId,
  })
  return updated
}

export async function logWaste({ user, body }) {
  const reason = String(body.reason || '').trim()
  if (reason.length < 3) throw new HttpError(400, 'Enter a reason for the waste.')
  return prisma.$transaction(async (tx) => {
    const settings = await tx.businessSettings.findUnique({ where: { id: 'default' } })
    if (body.productId) {
      const quantity = Number(body.quantity || 1)
      const { combined } = await buildPricedItems(tx, {
        branchId: body.branchId,
        items: [{ productId: body.productId, quantity, sizeKey: body.sizeKey, modifierOptionIds: body.modifierOptionIds || [] }],
        orderType: body.orderType || 'DINE_IN',
        settings,
        soldAt: new Date(),
      })
      for (const usage of combined) {
        await applyStockChange(tx, {
          branchId: body.branchId,
          ingredientId: usage.ingredient.id,
          quantityInStockUnit: -usage.quantity,
          type: 'WASTE',
          reason,
          referenceType: 'WASTE',
          referenceId: body.productId,
          userId: user.id,
          allowNegative: settings.allowNegativeStock,
        })
      }
      return tx.wasteLog.create({
        data: {
          branchId: body.branchId,
          productId: body.productId,
          quantity: new Prisma.Decimal(quantity),
          unit: 'unit',
          reason,
          createdById: user.id,
        },
      })
    }
    const ingredient = await tx.ingredient.findUnique({ where: { id: body.ingredientId } })
    if (!ingredient) throw new HttpError(404, 'Ingredient not found.')
    await applyStockChange(tx, {
      branchId: body.branchId,
      ingredientId: ingredient.id,
      quantityInStockUnit: -Number(body.quantity),
      type: 'WASTE',
      reason,
      referenceType: 'WASTE',
      referenceId: ingredient.id,
      userId: user.id,
      allowNegative: settings.allowNegativeStock,
    })
    return tx.wasteLog.create({
      data: {
        branchId: body.branchId,
        ingredientId: ingredient.id,
        quantity: new Prisma.Decimal(Number(body.quantity)),
        unit: ingredient.unit,
        reason,
        createdById: user.id,
      },
    })
  })
}

export { presentOrder }
