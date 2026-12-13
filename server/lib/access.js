import { HttpError } from './errors.js'

/** Permission checks never short-circuit on role. Super Admin must hold each key explicitly (including POS). */
export function can(user, permission) {
  return Boolean(user?.permissions?.has?.(permission))
}

export function isSuperAdmin(user) {
  return user?.roleKey === 'SUPER_ADMIN'
}

/** Real signed-in identity for audit (Super Admin stays visible while acting as another account). */
export function auditUserId(req) {
  return req.actor?.id || req.user?.id || null
}

export function assertPermission(user, permission) {
  if (!can(user, permission)) {
    throw new HttpError(403, 'You do not have permission for this action.')
  }
}

export function allowedBranchIds(user) {
  if (isSuperAdmin(user)) return null
  return user.branchIds
}

export function assertBranch(user, branchId) {
  if (!branchId) throw new HttpError(400, 'Choose a branch.')
  if (isSuperAdmin(user)) return branchId
  if (!user.branchIds.includes(branchId)) {
    throw new HttpError(403, 'You do not have access to this branch.')
  }
  return branchId
}

export function branchWhere(user, requestedId) {
  if (requestedId && requestedId !== 'all') {
    return assertBranch(user, requestedId)
  }
  if (isSuperAdmin(user)) return undefined
  if (!user.branchIds.length) throw new HttpError(403, 'No branch is assigned to this account.')
  return { in: user.branchIds }
}

export function presentEmployee(employee, user) {
  if (!employee) return employee
  const copy = { ...employee }
  delete copy.pinHash
  if (!can(user, 'employees.sensitive')) delete copy.hourlyCost
  if (copy.user?.passwordHash) {
    const { passwordHash, ...safeUser } = copy.user
    copy.user = safeUser
  }
  return copy
}
