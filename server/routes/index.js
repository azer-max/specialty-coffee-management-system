import { Router } from 'express'
import { authRouter } from './auth.js'
import { catalogRouter } from './catalog.js'
import { inventoryRouter } from './inventory.js'
import { orderRouter } from './orders.js'
import { peopleRouter } from './people.js'
import { operationsRouter } from './operations.js'
import { insightsRouter } from './insights.js'
import { requireAuth } from '../middleware/auth.js'

const OPEN = new Set(['/health', '/auth/login', '/auth/logout', '/attendance/clock'])

export function apiRouter() {
  const router = Router()
  router.get('/health', (req, res) => res.json({ ok: true }))
  router.use((req, res, next) => {
    if (OPEN.has(req.path)) return next()
    return requireAuth(req, res, next)
  })
  authRouter(router)
  catalogRouter(router)
  inventoryRouter(router)
  orderRouter(router)
  peopleRouter(router)
  operationsRouter(router)
  insightsRouter(router)
  router.use((req, res) => res.status(404).json({ error: 'That page or action was not found.' }))
  return router
}
