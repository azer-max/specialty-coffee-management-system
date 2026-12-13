import prisma, { Prisma } from '../lib/prisma.js'
import { HttpError } from '../lib/errors.js'
import { roundMoney, roundQty } from '../lib/units.js'

function decimal(value) {
  return new Prisma.Decimal(roundQty(value).toFixed(3))
}

async function decrementLots(tx, ingredientId, branchId, quantity) {
  const lots = await tx.stockLot.findMany({
    where: { ingredientId, branchId, quantity: { gt: 0 } },
    orderBy: [{ expiresAt: 'asc' }, { receivedAt: 'asc' }],
  })
  let left = quantity
  const taken = []
  for (const lot of lots) {
    if (left <= 0.0001) break
    const take = roundQty(Math.min(left, Number(lot.quantity)))
    if (take <= 0) continue
    await tx.stockLot.update({
      where: { id: lot.id },
      data: { quantity: { decrement: decimal(take) } },
    })
    taken.push({ lotId: lot.id, quantity: take })
    left = roundQty(left - take)
  }
  return taken
}

export async function applyStockChange(tx, {
  branchId,
  ingredientId,
  quantityInStockUnit,
  type,
  reason,
  referenceType,
  referenceId,
  userId,
  unitCost,
  allowNegative = false,
}) {
  const qty = roundQty(quantityInStockUnit)
  if (!qty) return null
  const balance = await tx.stockBalance.findUnique({
    where: { ingredientId_branchId: { ingredientId, branchId } },
    include: { ingredient: true },
  })
  if (!balance) {
    throw new HttpError(409, 'This ingredient is not stocked at the selected branch.')
  }
  const cost = unitCost ?? Number(balance.ingredient.averageUnitCost)

  let lotMeta = []
  if (qty < 0) {
    const needed = Math.abs(qty)
    if (!allowNegative) {
      const updated = await tx.stockBalance.updateMany({
        where: { id: balance.id, quantity: { gte: decimal(needed) } },
        data: { quantity: { decrement: decimal(needed) } },
      })
      if (updated.count !== 1) {
        throw new HttpError(409, `Not enough ${balance.ingredient.name}. ${roundQty(balance.quantity)} ${balance.ingredient.unit} left, and this action needs ${needed} ${balance.ingredient.unit}.`)
      }
    } else {
      await tx.stockBalance.update({
        where: { id: balance.id },
        data: { quantity: { increment: decimal(qty) } },
      })
    }
    lotMeta = await decrementLots(tx, ingredientId, branchId, neededAbsolute(qty))
  } else {
    await tx.stockBalance.update({
      where: { id: balance.id },
      data: { quantity: { increment: decimal(qty) } },
    })
    await tx.stockLot.create({
      data: {
        ingredientId,
        branchId,
        lotNumber: `IN-${Date.now()}`,
        quantity: decimal(qty),
        unitCost: new Prisma.Decimal(roundMoney(cost).toFixed(4)),
        location: balance.location,
      },
    })
  }

  return tx.stockMovement.create({
    data: {
      ingredientId,
      branchId,
      type,
      quantity: decimal(qty),
      unit: balance.ingredient.unit,
      unitCost: new Prisma.Decimal(roundMoney(cost).toFixed(4)),
      reason,
      referenceType,
      referenceId,
      metadata: lotMeta.length ? { lots: lotMeta } : undefined,
      createdById: userId || null,
    },
  })
}

function neededAbsolute(qty) {
  return roundQty(Math.abs(qty))
}

export async function receiveStock(tx, {
  branchId,
  ingredientId,
  quantity,
  unitCost,
  lotNumber,
  expiresAt,
  location,
  reason,
  referenceType,
  referenceId,
  userId,
}) {
  const ingredient = await tx.ingredient.findUnique({ where: { id: ingredientId } })
  const balance = await tx.stockBalance.findUnique({
    where: { ingredientId_branchId: { ingredientId, branchId } },
  })
  if (!ingredient || !balance) throw new HttpError(400, 'Stock this ingredient at the branch before receiving it.')
  const qty = roundQty(quantity)
  if (qty <= 0) throw new HttpError(400, 'Received quantity must be greater than zero.')
  const oldQty = Number(balance.quantity)
  const oldCost = Number(ingredient.averageUnitCost)
  const nextQty = oldQty + qty
  const nextCost = nextQty > 0 ? ((oldQty * oldCost) + (qty * Number(unitCost))) / nextQty : Number(unitCost)

  await tx.ingredient.update({
    where: { id: ingredientId },
    data: { averageUnitCost: new Prisma.Decimal(nextCost.toFixed(4)) },
  })
  await tx.stockBalance.update({
    where: { id: balance.id },
    data: { quantity: { increment: decimal(qty) }, location: location || balance.location },
  })
  await tx.stockLot.create({
    data: {
      ingredientId,
      branchId,
      lotNumber: lotNumber || `LOT-${Date.now()}`,
      quantity: decimal(qty),
      expiresAt: expiresAt ? new Date(expiresAt) : null,
      unitCost: new Prisma.Decimal(Number(unitCost).toFixed(4)),
      location: location || balance.location,
    },
  })
  return tx.stockMovement.create({
    data: {
      ingredientId,
      branchId,
      type: 'RECEIVE',
      quantity: decimal(qty),
      unit: ingredient.unit,
      unitCost: new Prisma.Decimal(Number(unitCost).toFixed(4)),
      reason,
      referenceType,
      referenceId,
      createdById: userId || null,
    },
  })
}

export async function restoreSale(tx, order, userId, type) {
  const movements = await tx.stockMovement.findMany({
    where: { referenceType: 'ORDER', referenceId: order.id, type: 'SALE' },
  })
  for (const movement of movements) {
    const qty = roundQty(Math.abs(Number(movement.quantity)))
    await tx.stockBalance.update({
      where: { ingredientId_branchId: { ingredientId: movement.ingredientId, branchId: movement.branchId } },
      data: { quantity: { increment: decimal(qty) } },
    })
    const lots = movement.metadata?.lots || []
    for (const lot of lots) {
      const existing = await tx.stockLot.findUnique({ where: { id: lot.lotId } })
      if (!existing) continue
      await tx.stockLot.update({
        where: { id: lot.lotId },
        data: { quantity: { increment: decimal(lot.quantity) } },
      })
    }
    await tx.stockMovement.create({
      data: {
        ingredientId: movement.ingredientId,
        branchId: movement.branchId,
        type,
        quantity: decimal(qty),
        unit: movement.unit,
        unitCost: movement.unitCost,
        reason: type === 'REFUND' ? `Refund ${order.number}` : `Void ${order.number}`,
        referenceType: 'ORDER',
        referenceId: order.id,
        createdById: userId,
      },
    })
  }
}

export async function ensureBalance(tx, ingredientId, branchId, location = 'Main store') {
  const existing = await tx.stockBalance.findUnique({
    where: { ingredientId_branchId: { ingredientId, branchId } },
  })
  if (existing) return existing
  return tx.stockBalance.create({
    data: { ingredientId, branchId, quantity: decimal(0), location },
  })
}

export { prisma }
