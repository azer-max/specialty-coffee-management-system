import { z } from 'zod'
import { HttpError } from './errors.js'

export function parse(schema, data) {
  const result = schema.safeParse(data)
  if (!result.success) {
    const message = result.error.issues[0]?.message || 'Check the highlighted fields.'
    throw new HttpError(400, message, result.error.flatten())
  }
  return result.data
}

export { z }
