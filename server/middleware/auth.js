import jwt from 'jsonwebtoken'
import prisma from '../lib/prisma.js'
import { HttpError } from '../lib/errors.js'
import { can } from '../lib/access.js'

const userInclude = {
  role: { include: { permissions: { include: { permission: true } } } },
  branches: true,
  employee: true,
}

function toAuthUser(user, { branchIds } = {}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    photoUrl: user.photoUrl || user.employee?.photoUrl || null,
    roleKey: user.role.key,
    roleName: user.role.name,
    permissions: new Set(user.role.permissions.map((row) => row.permission.key)),
    branchIds: branchIds || user.branches.map((row) => row.branchId),
    employeeId: user.employee?.id || null,
  }
}

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.amara_session
    if (!token) throw new HttpError(401, 'Sign in to continue.')
    const payload = jwt.verify(token, process.env.JWT_SECRET)
    const sessionUser = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: userInclude,
    })
    if (!sessionUser || !sessionUser.active) throw new HttpError(401, 'Sign in to continue.')

    if (payload.actingAsUserId) {
      if (sessionUser.role.key !== 'SUPER_ADMIN') {
        throw new HttpError(403, 'Only Super Admin can use account access.')
      }
      const target = await prisma.user.findUnique({
        where: { id: payload.actingAsUserId },
        include: userInclude,
      })
      if (!target || !target.active) {
        throw new HttpError(401, 'The accessed account is no longer available. Return to Super Admin.')
      }
      let branchIds = target.branches.map((row) => row.branchId)
      if (payload.actingBranchId) {
        if (!branchIds.includes(payload.actingBranchId) && sessionUser.role.key !== 'SUPER_ADMIN') {
          throw new HttpError(403, 'That account is not assigned to the selected branch.')
        }
        // Super Admin may select any of the target's branches; block foreign branches.
        if (!branchIds.includes(payload.actingBranchId)) {
          throw new HttpError(403, 'That account is not assigned to the selected branch.')
        }
        branchIds = [payload.actingBranchId]
      }
      req.actor = {
        id: sessionUser.id,
        email: sessionUser.email,
        name: sessionUser.name,
        photoUrl: sessionUser.photoUrl || sessionUser.employee?.photoUrl || null,
        roleKey: sessionUser.role.key,
        roleName: sessionUser.role.name,
      }
      req.user = {
        ...toAuthUser(target, { branchIds }),
        acting: true,
        actingBranchId: payload.actingBranchId || null,
      }
      req.actingContext = {
        userId: target.id,
        branchId: payload.actingBranchId || null,
        userName: target.name,
        roleKey: target.role.key,
        roleName: target.role.name,
      }
      next()
      return
    }

    req.actor = null
    req.actingContext = null
    req.user = toAuthUser(sessionUser)
    next()
  } catch (error) {
    next(error instanceof HttpError ? error : new HttpError(401, 'Sign in to continue.'))
  }
}

export function requirePermission(permission) {
  return (req, res, next) => {
    if (!can(req.user, permission)) {
      next(new HttpError(403, 'You do not have permission for this action.'))
      return
    }
    next()
  }
}

export { userInclude, toAuthUser }
