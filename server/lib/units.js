import { HttpError } from './errors.js'

const UNITS = {
  g: { dimension: 'mass', base: 1 },
  kg: { dimension: 'mass', base: 1000 },
  ml: { dimension: 'volume', base: 1 },
  l: { dimension: 'volume', base: 1000 },
  unit: { dimension: 'count', base: 1 },
}

export function roundQty(value) {
  return Math.round((Number(value) + Number.EPSILON) * 1000) / 1000
}

export function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100
}

export function convertQuantity(quantity, fromUnit, toUnit) {
  const from = UNITS[fromUnit]
  const to = UNITS[toUnit]
  if (!from || !to || from.dimension !== to.dimension) {
    throw new HttpError(400, `Cannot convert ${fromUnit} to ${toUnit}. Use grams, kilograms, milliliters, liters, or units.`)
  }
  return roundQty((Number(quantity) * from.base) / to.base)
}

export const UNIT_OPTIONS = ['g', 'kg', 'ml', 'l', 'unit']
