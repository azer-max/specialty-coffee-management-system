import { HttpError } from '../lib/errors.js'

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    next(error)
    return
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, details: error.details || null })
    return
  }
  console.error(error)
  res.status(500).json({ error: 'Something went wrong. Please try again.' })
}
