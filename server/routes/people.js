import bcrypt from 'bcryptjs'
import prisma from '../lib/prisma.js'
import { asyncHandler } from '../lib/http.js'
import { HttpError } from '../lib/errors.js'
import { parse, z } from '../lib/validate.js'
import { requirePermission } from '../middleware/auth.js'
import { assertBranch, auditUserId, branchWhere, can, isSuperAdmin, presentEmployee } from '../lib/access.js'
import { resolvePhotoInput } from '../lib/photos.js'
import { audit } from '../services/audit.js'
import { attempts, registerFailure, clearFailure } from './auth.js'

async function transferLoginBranches(tx, userId, branchId, { isManager = false } = {}) {
  await tx.userBranch.deleteMany({ where: { userId } })
  await tx.userBranch.create({ data: { userId, branchId, isManager } })
}

const hours = z.record(z.object({ open: z.string(), close: z.string() }))

export function peopleRouter(router) {
  router.get('/branches', requirePermission('dashboard.view'), asyncHandler(async (req, res) => {
    const where = isSuperAdmin(req.user) ? {} : { id: { in: req.user.branchIds } }
    const branches = await prisma.branch.findMany({
      where,
      include: {
        terminals: true,
        users: { include: { user: { select: { id: true, name: true, email: true, photoUrl: true, role: true } } } },
        _count: { select: { employees: true } },
      },
      orderBy: { name: 'asc' },
    })
    res.json({ data: branches })
  }))

  /** Super Admin (or anyone with employees.manage) can list login accounts, scoped to the selected branch. */
  router.get('/accounts', requirePermission('employees.manage'), asyncHandler(async (req, res) => {
    const branch = branchWhere(req.user, req.query.branchId)
    const users = await prisma.user.findMany({
      where: branch
        ? { branches: { some: { branchId: branch } } }
        : (isSuperAdmin(req.user) ? {} : { branches: { some: { branchId: { in: req.user.branchIds } } } }),
      include: {
        role: true,
        branches: { include: { branch: true } },
        employee: { include: { branch: true } },
      },
      orderBy: { name: 'asc' },
    })
    res.json({
      data: users.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        photoUrl: user.photoUrl || user.employee?.photoUrl || null,
        active: user.active,
        roleKey: user.role.key,
        roleName: user.role.name,
        branches: user.branches.map((row) => ({ id: row.branch.id, name: row.branch.name, isManager: row.isManager })),
        employeeId: user.employee?.id || null,
        employeeBranchId: user.employee?.branchId || null,
      })),
    })
  }))

  router.post('/branches', requirePermission('branches.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      code: z.string().min(2).max(6),
      name: z.string().min(2),
      nameAr: z.string().min(2),
      address: z.string().min(3),
      city: z.string().min(2),
      phone: z.string().min(5),
      email: z.string().email(),
      photoUrl: z.string().optional().nullable(),
      timezone: z.string().default('Africa/Cairo'),
      currency: z.string().default('EGP'),
      taxRate: z.number().min(0).max(1),
      openingHours: hours,
    }), req.body)
    const { photoUrl: photoInput, ...rest } = body
    const photoUrl = photoInput ? resolvePhotoInput(photoInput) : null
    const branch = await prisma.branch.create({
      data: { ...rest, code: rest.code.toUpperCase(), photoUrl },
    })
    await audit({ userId: auditUserId(req), action: 'CREATE', entity: 'Branch', entityId: branch.id })
    res.status(201).json(branch)
  }))

  router.patch('/branches/:id', requirePermission('branches.manage'), asyncHandler(async (req, res) => {
    const existing = await prisma.branch.findUnique({ where: { id: req.params.id } })
    if (!existing) throw new HttpError(404, 'Branch not found.')
    const body = parse(z.object({
      name: z.string().min(2).optional(),
      nameAr: z.string().min(2).optional(),
      address: z.string().min(3).optional(),
      city: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().email().optional(),
      photoUrl: z.string().optional().nullable(),
      timezone: z.string().optional(),
      currency: z.string().optional(),
      taxRate: z.number().min(0).max(1).optional(),
      active: z.boolean().optional(),
      openingHours: hours.optional(),
    }), req.body)
    const { photoUrl: photoInput, ...rest } = body
    const photoUrl = photoInput === undefined ? undefined : resolvePhotoInput(photoInput)
    const branch = await prisma.branch.update({
      where: { id: existing.id },
      data: { ...rest, ...(photoUrl !== undefined ? { photoUrl } : {}) },
    })
    if (body.active === false) {
      await audit({ userId: auditUserId(req), action: 'DEACTIVATE', entity: 'Branch', entityId: branch.id })
    }
    res.json(branch)
  }))

  router.post('/branches/:id/managers', requirePermission('branches.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({ userId: z.string(), isManager: z.boolean() }), req.body)
    const link = await prisma.userBranch.upsert({
      where: { userId_branchId: { userId: body.userId, branchId: req.params.id } },
      update: { isManager: body.isManager },
      create: { userId: body.userId, branchId: req.params.id, isManager: body.isManager },
    })
    res.json(link)
  }))

  router.get('/employees', requirePermission('employees.view'), asyncHandler(async (req, res) => {
    const branch = branchWhere(req.user, req.query.branchId)
    const employees = await prisma.employee.findMany({
      where: {
        ...(branch ? { branchId: branch } : {}),
        ...(req.query.search ? { name: { contains: req.query.search, mode: 'insensitive' } } : {}),
      },
      include: { branch: true, user: { select: { id: true, email: true, photoUrl: true, role: true, branches: true } } },
      orderBy: { name: 'asc' },
    })
    res.json({ data: employees.map((employee) => presentEmployee(employee, req.user)) })
  }))

  router.post('/employees', requirePermission('employees.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      name: z.string().min(2),
      nameAr: z.string().optional().nullable(),
      title: z.string().min(2),
      phone: z.string().min(5),
      email: z.string().email().optional().nullable(),
      photoUrl: z.string().optional().nullable(),
      status: z.enum(['ACTIVE', 'ON_LEAVE', 'INACTIVE']).optional(),
      branchId: z.string(),
      hourlyCost: z.number().min(0).optional().nullable(),
      pin: z.string().regex(/^\d{4}$/, 'PIN must be 4 digits.').optional(),
      login: z.object({
        email: z.string().email(),
        password: z.string().min(8, 'Use at least 8 characters.'),
        roleKey: z.string(),
      }).optional(),
    }), req.body)
    assertBranch(req.user, body.branchId)
    if (body.hourlyCost != null && !can(req.user, 'employees.sensitive')) {
      throw new HttpError(403, 'You cannot set wage information.')
    }
    const photoUrl = body.photoUrl ? resolvePhotoInput(body.photoUrl) : null
    const employee = await prisma.$transaction(async (tx) => {
      let userId = null
      if (body.login) {
        const role = await tx.role.findUnique({ where: { key: body.login.roleKey } })
        if (!role) throw new HttpError(400, 'Choose a valid role.')
        const user = await tx.user.create({
          data: {
            name: body.name,
            email: body.login.email.toLowerCase(),
            photoUrl,
            passwordHash: await bcrypt.hash(body.login.password, 10),
            roleId: role.id,
            branches: { create: { branchId: body.branchId, isManager: body.login.roleKey === 'BRANCH_MANAGER' } },
          },
        })
        userId = user.id
      }
      return tx.employee.create({
        data: {
          name: body.name,
          nameAr: body.nameAr || null,
          title: body.title,
          phone: body.phone,
          email: body.email || body.login?.email || null,
          photoUrl,
          status: body.status || 'ACTIVE',
          branchId: body.branchId,
          hourlyCost: body.hourlyCost ?? null,
          pinHash: body.pin ? await bcrypt.hash(body.pin, 10) : null,
          userId,
        },
        include: { branch: true, user: { select: { id: true, email: true, photoUrl: true, role: true } } },
      })
    })
    res.status(201).json(presentEmployee(employee, req.user))
  }))

  router.patch('/employees/:id', requirePermission('employees.manage'), asyncHandler(async (req, res) => {
    const existing = await prisma.employee.findUnique({ where: { id: req.params.id } })
    if (!existing) throw new HttpError(404, 'Employee not found.')
    assertBranch(req.user, existing.branchId)
    const body = parse(z.object({
      name: z.string().min(2).optional(),
      nameAr: z.string().optional().nullable(),
      title: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().email().optional().nullable(),
      photoUrl: z.string().optional().nullable(),
      status: z.enum(['ACTIVE', 'ON_LEAVE', 'INACTIVE']).optional(),
      branchId: z.string().optional(),
      hourlyCost: z.number().min(0).nullable().optional(),
      pin: z.string().regex(/^\d{4}$/).optional(),
    }), req.body)
    if (body.branchId) assertBranch(req.user, body.branchId)
    if (body.hourlyCost !== undefined && !can(req.user, 'employees.sensitive')) {
      throw new HttpError(403, 'You cannot set wage information.')
    }
    const { pin, photoUrl: photoInput, branchId: nextBranchId, ...rest } = body
    const photoUrl = photoInput === undefined ? undefined : resolvePhotoInput(photoInput)
    const employee = await prisma.$transaction(async (tx) => {
      if (nextBranchId && nextBranchId !== existing.branchId && existing.userId) {
        const link = await tx.userBranch.findFirst({ where: { userId: existing.userId, branchId: existing.branchId } })
        await transferLoginBranches(tx, existing.userId, nextBranchId, { isManager: Boolean(link?.isManager) })
        await tx.user.update({
          where: { id: existing.userId },
          data: {
            ...(rest.name ? { name: rest.name } : {}),
            ...(photoUrl !== undefined ? { photoUrl } : {}),
          },
        })
      } else if (existing.userId && (rest.name || photoUrl !== undefined)) {
        await tx.user.update({
          where: { id: existing.userId },
          data: {
            ...(rest.name ? { name: rest.name } : {}),
            ...(photoUrl !== undefined ? { photoUrl } : {}),
          },
        })
      }
      return tx.employee.update({
        where: { id: existing.id },
        data: {
          ...rest,
          ...(nextBranchId ? { branchId: nextBranchId } : {}),
          ...(photoUrl !== undefined ? { photoUrl } : {}),
          ...(pin ? { pinHash: await bcrypt.hash(pin, 10) } : {}),
        },
        include: { branch: true, user: { select: { id: true, email: true, photoUrl: true, role: true, branches: true } } },
      })
    })
    if (nextBranchId && nextBranchId !== existing.branchId) {
      await audit({
        userId: auditUserId(req),
        action: 'TRANSFER_BRANCH',
        entity: 'Employee',
        entityId: employee.id,
        metadata: { fromBranchId: existing.branchId, toBranchId: nextBranchId, userId: existing.userId },
      })
    }
    res.json(presentEmployee(employee, req.user))
  }))

  router.post('/employees/:id/transfer', requirePermission('employees.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      branchId: z.string(),
      force: z.boolean().optional(),
      confirm: z.boolean().optional(),
    }), req.body)
    const existing = await prisma.employee.findUnique({
      where: { id: req.params.id },
      include: {
        branch: true,
        user: { include: { branches: true } },
      },
    })
    if (!existing) throw new HttpError(404, 'Employee not found.')
    assertBranch(req.user, existing.branchId)
    assertBranch(req.user, body.branchId)
    if (body.branchId === existing.branchId) {
      return res.json(presentEmployee(existing, req.user))
    }
    const destination = await prisma.branch.findUnique({ where: { id: body.branchId } })
    if (!destination) throw new HttpError(404, 'Destination branch not found.')

    const [openAttendance, activeShift, openOrders] = await Promise.all([
      prisma.attendance.findFirst({ where: { employeeId: existing.id, clockOut: null } }),
      prisma.shift.findFirst({ where: { employeeId: existing.id, status: 'IN_PROGRESS' } }),
      existing.userId
        ? prisma.order.findMany({
          where: { userId: existing.userId, status: { in: ['HELD', 'OPEN', 'IN_PROGRESS'] } },
          select: { id: true, number: true, status: true },
        })
        : Promise.resolve([]),
    ])
    const blockers = []
    if (openAttendance) blockers.push({ type: 'OPEN_ATTENDANCE', message: 'Clock out this employee before transferring.' })
    if (activeShift) blockers.push({ type: 'ACTIVE_SHIFT', message: 'End or reassign the active shift before transferring.' })
    if (openOrders.length) {
      blockers.push({
        type: 'OPEN_ORDERS',
        message: `Resolve ${openOrders.length} held or open order(s) before transferring.`,
        orders: openOrders,
      })
    }
    if (blockers.length && !body.force) {
      throw new HttpError(409, 'Resolve active work before transferring this employee.', {
        blockers,
        employeeName: existing.name,
        fromBranch: existing.branch?.name,
        toBranch: destination.name,
      })
    }

    const wasManager = existing.user?.branches?.some((row) => row.branchId === existing.branchId && row.isManager)
    const employee = await prisma.$transaction(async (tx) => {
      if (existing.userId) {
        await transferLoginBranches(tx, existing.userId, body.branchId, { isManager: Boolean(wasManager) })
      }
      return tx.employee.update({
        where: { id: existing.id },
        data: { branchId: body.branchId },
        include: { branch: true, user: { select: { id: true, email: true, photoUrl: true, role: true, branches: true } } },
      })
    })
    await audit({
      userId: auditUserId(req),
      action: 'TRANSFER_BRANCH',
      entity: 'Employee',
      entityId: employee.id,
      branchId: body.branchId,
      metadata: {
        fromBranchId: existing.branchId,
        fromBranchName: existing.branch?.name,
        toBranchId: body.branchId,
        toBranchName: destination.name,
        userId: existing.userId,
        employeeName: existing.name,
        adminId: auditUserId(req),
        forced: Boolean(body.force),
        date: new Date().toISOString(),
      },
    })
    res.json(presentEmployee(employee, req.user))
  }))

  router.get('/shifts', requirePermission('employees.view'), asyncHandler(async (req, res) => {
    const branch = branchWhere(req.user, req.query.branchId)
    const shifts = await prisma.shift.findMany({
      where: {
        ...(branch ? { branchId: branch } : {}),
        ...(req.query.from && req.query.to ? { startsAt: { gte: new Date(req.query.from), lt: new Date(req.query.to) } } : {}),
      },
      include: { employee: true, branch: true, attendance: true },
      orderBy: { startsAt: 'asc' },
    })
    res.json({
      data: shifts.map((shift) => ({
        ...shift,
        employee: presentEmployee(shift.employee, req.user),
      })),
    })
  }))

  router.post('/shifts', requirePermission('shifts.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      employeeId: z.string(),
      branchId: z.string(),
      startsAt: z.string(),
      endsAt: z.string(),
      roleLabel: z.string().min(2),
    }), req.body)
    assertBranch(req.user, body.branchId)
    if (new Date(body.endsAt) <= new Date(body.startsAt)) throw new HttpError(400, 'The shift must end after it starts.')
    const shift = await prisma.shift.create({
      data: { ...body, startsAt: new Date(body.startsAt), endsAt: new Date(body.endsAt) },
      include: { employee: true },
    })
    res.status(201).json(shift)
  }))

  router.post('/attendance/clock', asyncHandler(async (req, res) => {
    const body = parse(z.object({
      pin: z.string().regex(/^\d{4}$/, 'Enter the 4 digit PIN.'),
      branchId: z.string(),
    }), req.body)
    const key = `pin:${req.ip}:${body.branchId}`
    if ((attempts.get(key)?.count || 0) > 8) {
      throw new HttpError(429, 'Too many attempts. Wait a moment and try again.')
    }
    const employees = await prisma.employee.findMany({ where: { branchId: body.branchId, status: 'ACTIVE', pinHash: { not: null } } })
    let match = null
    for (const employee of employees) {
      if (await bcrypt.compare(body.pin, employee.pinHash)) {
        match = employee
        break
      }
    }
    if (!match) {
      registerFailure(key)
      throw new HttpError(401, 'That PIN was not recognized for this branch.')
    }
    clearFailure(key)
    const open = await prisma.attendance.findFirst({ where: { employeeId: match.id, clockOut: null }, orderBy: { clockIn: 'desc' } })
    if (open) {
      const updated = await prisma.attendance.update({ where: { id: open.id }, data: { clockOut: new Date() } })
      const shift = open.shiftId ? await prisma.shift.update({ where: { id: open.shiftId }, data: { status: 'COMPLETED' } }) : null
      return res.json({ action: 'OUT', attendance: updated, employee: match.name, shift })
    }
    const shift = await prisma.shift.findFirst({
      where: { employeeId: match.id, startsAt: { lte: new Date(Date.now() + 2 * 36e5) }, endsAt: { gte: new Date(Date.now() - 2 * 36e5) } },
      orderBy: { startsAt: 'asc' },
    })
    const attendance = await prisma.attendance.create({
      data: { employeeId: match.id, branchId: body.branchId, shiftId: shift?.id || null, clockIn: new Date() },
    })
    if (shift) await prisma.shift.update({ where: { id: shift.id }, data: { status: 'IN_PROGRESS' } })
    res.status(201).json({ action: 'IN', attendance, employee: match.name })
  }))

  router.patch('/attendance/:id', requirePermission('shifts.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      clockIn: z.string().optional(),
      clockOut: z.string().nullable().optional(),
      breakMinutes: z.number().min(0).optional(),
      reason: z.string().min(3, 'Enter why this time is being changed.'),
    }), req.body)
    const attendance = await prisma.attendance.update({
      where: { id: req.params.id },
      data: {
        ...(body.clockIn ? { clockIn: new Date(body.clockIn) } : {}),
        ...(body.clockOut !== undefined ? { clockOut: body.clockOut ? new Date(body.clockOut) : null } : {}),
        ...(body.breakMinutes != null ? { breakMinutes: body.breakMinutes } : {}),
        adjustmentNote: body.reason,
        adjustedById: req.user.id,
      },
    })
    await audit({ userId: req.user.id, action: 'ADJUST_TIME', entity: 'Attendance', entityId: attendance.id, metadata: { reason: body.reason } })
    res.json(attendance)
  }))

  router.get('/employees/:id/performance', requirePermission('employees.view'), asyncHandler(async (req, res) => {
    const employee = await prisma.employee.findUnique({ where: { id: req.params.id }, include: { user: true, branch: true } })
    if (!employee) throw new HttpError(404, 'Employee not found.')
    assertBranch(req.user, employee.branchId)
    const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 30 * 86400000)
    const to = req.query.to ? new Date(req.query.to) : new Date()
    const orders = employee.userId
      ? await prisma.order.findMany({ where: { userId: employee.userId, status: 'COMPLETED', completedAt: { gte: from, lt: to } } })
      : []
    const attendance = await prisma.attendance.findMany({ where: { employeeId: employee.id, clockIn: { gte: from, lt: to } } })
    const hoursWorked = attendance.reduce((sum, row) => {
      const end = row.clockOut ? new Date(row.clockOut) : new Date()
      return sum + Math.max(0, (end - new Date(row.clockIn)) / 36e5 - row.breakMinutes / 60)
    }, 0)
    const sales = orders.reduce((sum, order) => sum + Number(order.subtotal) - Number(order.discount), 0)
    const payload = {
      employee: presentEmployee(employee, req.user),
      sales: Math.round(sales * 100) / 100,
      orders: orders.length,
      hours: Math.round(hoursWorked * 100) / 100,
      salesPerHour: hoursWorked ? Math.round((sales / hoursWorked) * 100) / 100 : 0,
    }
    if (can(req.user, 'employees.sensitive') || can(req.user, 'finance.view')) {
      const labor = employee.hourlyCost ? hoursWorked * Number(employee.hourlyCost) : null
      payload.laborCost = labor == null ? null : Math.round(labor * 100) / 100
      payload.laborPercent = labor == null || !sales ? null : Math.round((labor / sales) * 1000) / 10
      payload.wageMissing = employee.hourlyCost == null
    }
    res.json(payload)
  }))
}
