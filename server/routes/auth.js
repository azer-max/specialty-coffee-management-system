import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import prisma from '../lib/prisma.js'
import { asyncHandler } from '../lib/http.js'
import { HttpError } from '../lib/errors.js'
import { parse, z } from '../lib/validate.js'
import { requireAuth, userInclude } from '../middleware/auth.js'
import { isSuperAdmin, auditUserId } from '../lib/access.js'
import { audit } from '../services/audit.js'

const attempts = new Map()

function registerFailure(key) {
  const now = Date.now()
  const bucket = attempts.get(key) || { count: 0, reset: now + 10 * 60 * 1000 }
  if (now > bucket.reset) {
    bucket.count = 0
    bucket.reset = now + 10 * 60 * 1000
  }
  bucket.count += 1
  attempts.set(key, bucket)
  if (bucket.count > 8) throw new HttpError(429, 'Too many attempts. Wait a moment and try again.')
}

function clearFailure(key) {
  attempts.delete(key)
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    photoUrl: user.photoUrl || user.employee?.photoUrl || null,
    roleKey: user.role.key,
    roleName: user.role.name,
    permissions: user.role.permissions.map((row) => row.permission.key),
    branchIds: user.branches.map((row) => row.branchId),
    employeeId: user.employee?.id || null,
  }
}

function sessionCookie(res, token) {
  res.cookie('amara_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 12 * 60 * 60 * 1000,
  })
}

function signSession(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '12h' })
}

export function authRouter(router) {
  router.post('/auth/login', asyncHandler(async (req, res) => {
    const body = parse(z.object({
      email: z.string().email('Enter a valid email.'),
      password: z.string().min(1, 'Enter your password.'),
    }), req.body)
    const key = `${req.ip}:${body.email.toLowerCase()}`
    registerFailure(key)
    const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() }, include: userInclude })
    const matches = user ? await bcrypt.compare(body.password, user.passwordHash) : false
    if (!user || !user.active || !matches) throw new HttpError(401, 'Email or password is incorrect.')
    clearFailure(key)
    const token = signSession({ sub: user.id })
    sessionCookie(res, token)
    res.json({ user: publicUser(user) })
  }))

  router.post('/auth/logout', (req, res) => {
    res.clearCookie('amara_session')
    res.json({ ok: true })
  })

  router.get('/auth/me', requireAuth, asyncHandler(async (req, res) => {
    const effectiveId = req.user.id
    const user = await prisma.user.findUnique({ where: { id: effectiveId }, include: userInclude })
    const branchFilter = isSuperAdmin(req.user)
      ? {}
      : { id: { in: req.user.branchIds } }
    const branches = await prisma.branch.findMany({
      where: branchFilter,
      include: { terminals: true },
      orderBy: { name: 'asc' },
    })
    const settings = await prisma.businessSettings.findUnique({ where: { id: 'default' } })
    let actingContext = null
    if (req.actingContext) {
      const branch = req.actingContext.branchId
        ? await prisma.branch.findUnique({ where: { id: req.actingContext.branchId } })
        : null
      actingContext = {
        ...req.actingContext,
        branchName: branch?.name || null,
      }
    }
    const presented = publicUser(user)
    presented.branchIds = req.user.branchIds
    res.json({
      user: presented,
      actor: req.actor || null,
      actingContext,
      branches,
      settings: settings ? {
        businessName: settings.businessName,
        businessNameAr: settings.businessNameAr,
        currency: settings.currency,
        taxRate: settings.taxRate,
        taxName: settings.taxName,
        demoMode: settings.demoMode,
        paymentMethods: settings.paymentMethods,
        maxDiscountPercent: settings.maxDiscountPercent,
        freshnessDegassingDays: settings.freshnessDegassingDays,
        freshnessPeakDays: settings.freshnessPeakDays,
        freshnessAgingDays: settings.freshnessAgingDays,
        blockExpiredSales: settings.blockExpiredSales,
        targetRedistribution: settings.targetRedistribution,
        eReceiptStatus: settings.eReceiptStatus,
      } : null,
    })
  }))

  /** Delegated account context — keeps Super Admin identity in the JWT `sub` for audit. */
  router.post('/auth/access-account', requireAuth, asyncHandler(async (req, res) => {
    if (req.actor) throw new HttpError(400, 'Return to Super Admin before accessing another account.')
    if (!isSuperAdmin(req.user)) throw new HttpError(403, 'Only Super Admin can access another account.')
    const body = parse(z.object({
      userId: z.string().min(1),
      branchId: z.string().min(1),
    }), req.body)
    const target = await prisma.user.findUnique({
      where: { id: body.userId },
      include: { role: true, branches: { include: { branch: true } }, employee: true },
    })
    if (!target || !target.active) throw new HttpError(404, 'Account not found.')
    if (target.id === req.user.id) throw new HttpError(400, 'You are already signed in as this account.')
    const link = target.branches.find((row) => row.branchId === body.branchId)
    if (!link) throw new HttpError(400, 'Choose a branch assigned to that account.')
    const token = signSession({
      sub: req.user.id,
      actingAsUserId: target.id,
      actingBranchId: body.branchId,
    })
    sessionCookie(res, token)
    await audit({
      userId: auditUserId(req),
      action: 'ACCESS_ACCOUNT',
      entity: 'User',
      entityId: target.id,
      branchId: body.branchId,
      metadata: {
        targetUserId: target.id,
        targetEmail: target.email,
        targetRole: target.role.key,
        branchId: body.branchId,
        branchName: link.branch.name,
        adminId: req.user.id,
        adminEmail: req.user.email,
      },
    })
    res.json({
      ok: true,
      actingContext: {
        userId: target.id,
        userName: target.name,
        roleKey: target.role.key,
        roleName: target.role.name,
        branchId: body.branchId,
        branchName: link.branch.name,
      },
    })
  }))

  router.post('/auth/return-admin', requireAuth, asyncHandler(async (req, res) => {
    if (!req.actor) throw new HttpError(400, 'You are not in an account-access context.')
    const previous = req.actingContext
    const token = signSession({ sub: req.actor.id })
    sessionCookie(res, token)
    await audit({
      userId: req.actor.id,
      action: 'RETURN_ADMIN',
      entity: 'User',
      entityId: previous?.userId || null,
      branchId: previous?.branchId || null,
      metadata: {
        previousUserId: previous?.userId,
        previousBranchId: previous?.branchId,
        adminId: req.actor.id,
      },
    })
    res.json({ ok: true })
  }))
}

export { registerFailure, clearFailure, attempts }
