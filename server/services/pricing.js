import { HttpError } from '../lib/errors.js'
import { convertQuantity, roundMoney, roundQty } from '../lib/units.js'

export function explodeUsage({ items, sizeFactor, modifierDeltas, orderType, quantity }) {
  const buckets = new Map()
  const add = (ingredientId, qty, unit) => {
    if (!ingredientId) return
    const current = buckets.get(ingredientId) || []
    current.push({ qty: Number(qty), unit })
    buckets.set(ingredientId, current)
  }

  for (const item of items) {
    if (item.appliesTo !== 'ALWAYS' && item.appliesTo !== orderType) continue
    const factor = item.scales ? sizeFactor : 1
    add(item.ingredientId, Number(item.quantity) * factor * quantity, item.unit)
  }

  for (const delta of modifierDeltas) {
    const factor = delta.scales ? sizeFactor : 1
    add(delta.ingredientId, Number(delta.quantity) * factor * quantity, delta.unit)
  }

  return buckets
}

export function netUsage(buckets, ingredientsById) {
  const lines = []
  for (const [ingredientId, parts] of buckets) {
    const ingredient = ingredientsById.get(ingredientId)
    if (!ingredient) throw new HttpError(400, 'A recipe ingredient is missing.')
    let qty = 0
    for (const part of parts) {
      qty += convertQuantity(part.qty, part.unit, ingredient.unit)
    }
    qty = roundQty(qty)
    if (qty <= 0) continue
    lines.push({
      ingredient,
      quantity: qty,
      unitCost: Number(ingredient.averageUnitCost),
      cost: roundMoney(qty * Number(ingredient.averageUnitCost)),
    })
  }
  lines.sort((a, b) => a.ingredient.id.localeCompare(b.ingredient.id))
  return lines
}

export function theoreticalCost(items, ingredientsById, sizeFactor = 1) {
  const buckets = explodeUsage({
    items,
    sizeFactor,
    modifierDeltas: [],
    orderType: 'DINE_IN',
    quantity: 1,
  })
  return netUsage(buckets, ingredientsById).reduce((sum, line) => sum + line.cost, 0)
}
