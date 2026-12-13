import 'dotenv/config'
import request from 'supertest'
import bcrypt from 'bcryptjs'
import { afterAll, beforeAll, expect, test } from 'vitest'
import app from '../app.js'
import prisma from '../lib/prisma.js'

const password = 'Test1234!'
let adminCookie
let cashierCookie
let branch
let otherBranch
let ingredient
let product

async function cookieFor(email) {
  const response = await request(app).post('/api/auth/login').send({ email, password })
  expect(response.status).toBe(200)
  return response.headers['set-cookie']
}

beforeAll(async () => {
  const permissionKeys = ['pos.checkout', 'pos.refund', 'orders.view', 'dashboard.view', 'inventory.view']
  const permissions = []
  for (const key of permissionKeys) {
    permissions.push(await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key, label: key },
    }))
  }
  const adminRole = await prisma.role.upsert({
    where: { key: 'TEST_ADMIN' },
    update: {},
    create: { key: 'TEST_ADMIN', name: 'Test admin' },
  })
  const cashierRole = await prisma.role.upsert({
    where: { key: 'TEST_CASHIER' },
    update: {},
    create: { key: 'TEST_CASHIER', name: 'Test cashier' },
  })
  await prisma.rolePermission.deleteMany({ where: { roleId: { in: [adminRole.id, cashierRole.id] } } })
  await prisma.rolePermission.createMany({
    data: [
      ...permissions.map((permission) => ({ roleId: adminRole.id, permissionId: permission.id })),
      ...permissions.filter((permission) => permission.key !== 'pos.refund').map((permission) => ({ roleId: cashierRole.id, permissionId: permission.id })),
    ],
  })
  const passwordHash = await bcrypt.hash(password, 10)
  branch = await prisma.branch.create({
    data: { code: `T${Date.now().toString().slice(-5)}`, name: 'Test Branch', nameAr: 'فرع اختبار', address: '1 Test Street', city: 'Cairo', phone: '01000000000', email: `branch-${Date.now()}@test.cafe`, openingHours: { sat: { open: '08:00', close: '23:00' } } },
  })
  otherBranch = await prisma.branch.create({
    data: { code: `U${Date.now().toString().slice(-5)}`, name: 'Other Branch', nameAr: 'فرع آخر', address: '2 Test Street', city: 'Cairo', phone: '01000000001', email: `other-${Date.now()}@test.cafe`, openingHours: { sat: { open: '08:00', close: '23:00' } } },
  })
  const stamp = Date.now()
  await prisma.user.create({
    data: { email: `workflow-admin-${stamp}@test.cafe`, name: 'Workflow Admin', passwordHash, roleId: adminRole.id, branches: { create: { branchId: branch.id } } },
  })
  await prisma.user.create({
    data: { email: `workflow-cashier-${stamp}@test.cafe`, name: 'Workflow Cashier', passwordHash, roleId: cashierRole.id, branches: { create: { branchId: branch.id } } },
  })
  await prisma.businessSettings.upsert({
    where: { id: 'default' },
    update: { paymentMethods: ['CASH', 'CARD', 'INSTAPAY', 'OTHER'], maxDiscountPercent: 15, allowNegativeStock: false, blockExpiredSales: true },
    create: {
      id: 'default',
      businessName: 'Test Coffee',
      businessNameAr: 'قهوة اختبار',
      paymentMethods: ['CASH', 'CARD', 'INSTAPAY', 'OTHER'],
    },
  })
  const category = await prisma.category.create({ data: { name: 'Test', nameAr: 'اختبار', slug: `test-${Date.now()}`, sortOrder: 99 } })
  ingredient = await prisma.ingredient.create({
    data: { name: 'Test cups', nameAr: 'أكواب اختبار', sku: `CUP-${Date.now()}`, category: 'Packaging', unit: 'unit', averageUnitCost: 2, minStock: 1, reorderPoint: 2 },
  })
  await prisma.stockBalance.create({ data: { ingredientId: ingredient.id, branchId: branch.id, quantity: 10 } })
  product = await prisma.product.create({
    data: {
      name: 'Test drink',
      nameAr: 'مشروب اختبار',
      sku: `DRINK-${Date.now()}`,
      categoryId: category.id,
      price: 50,
      tracksRecipe: true,
      recipe: { create: { name: 'Test recipe', revisions: { create: { version: 1, isCurrent: true, items: { create: { ingredientId: ingredient.id, quantity: 1, unit: 'unit', scales: false } } } } } },
    },
  })
  adminCookie = await cookieFor(`workflow-admin-${stamp}@test.cafe`)
  cashierCookie = await cookieFor(`workflow-cashier-${stamp}@test.cafe`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

function sale(key, quantity = 2) {
  return request(app)
    .post('/api/orders/checkout')
    .set('Cookie', adminCookie)
    .set('Idempotency-Key', key)
    .send({
      branchId: branch.id,
      orderType: 'DINE_IN',
      discount: 0,
      items: [{ productId: product.id, quantity }],
      payment: { method: 'CASH', tendered: 500 },
    })
}

test('checkout deducts the recipe once and a repeated reference does not deduct again', async () => {
  const key = `once-${Date.now()}`
  const first = await sale(key)
  expect(first.status).toBe(201)
  const afterFirst = await prisma.stockBalance.findUnique({ where: { ingredientId_branchId: { ingredientId: ingredient.id, branchId: branch.id } } })
  expect(Number(afterFirst.quantity)).toBe(8)
  const second = await sale(key)
  expect(second.status).toBe(201)
  expect(second.body.order.id).toBe(first.body.order.id)
  const afterSecond = await prisma.stockBalance.findUnique({ where: { ingredientId_branchId: { ingredientId: ingredient.id, branchId: branch.id } } })
  expect(Number(afterSecond.quantity)).toBe(8)
})

test('the same reference cannot be reused for a different sale', async () => {
  const key = `mismatch-${Date.now()}`
  const first = await sale(key, 1)
  expect(first.status).toBe(201)
  const second = await sale(key, 2)
  expect(second.status).toBe(409)
})

test('a refund restores stock once and a second refund does not restore it again', async () => {
  const key = `refund-${Date.now()}`
  const created = await sale(key, 2)
  expect(created.status).toBe(201)
  const refund = await request(app).post(`/api/orders/${created.body.order.id}/refund`).set('Cookie', adminCookie)
  expect(refund.status).toBe(200)
  const restored = await prisma.stockBalance.findUnique({ where: { ingredientId_branchId: { ingredientId: ingredient.id, branchId: branch.id } } })
  const before = Number(restored.quantity)
  const again = await request(app).post(`/api/orders/${created.body.order.id}/refund`).set('Cookie', adminCookie)
  expect(again.status).toBe(400)
  const after = await prisma.stockBalance.findUnique({ where: { ingredientId_branchId: { ingredientId: ingredient.id, branchId: branch.id } } })
  expect(Number(after.quantity)).toBe(before)
})

test('a sale that needs more stock than is available changes nothing', async () => {
  const before = await prisma.stockBalance.findUnique({ where: { ingredientId_branchId: { ingredientId: ingredient.id, branchId: branch.id } } })
  const response = await request(app)
    .post('/api/orders/checkout')
    .set('Cookie', adminCookie)
    .set('Idempotency-Key', `short-${Date.now()}`)
    .send({
      branchId: branch.id,
      orderType: 'DINE_IN',
      discount: 0,
      items: [{ productId: product.id, quantity: 50 }],
      payment: { method: 'CASH', tendered: 100000 },
    })
  expect(response.status).toBe(409)
  const after = await prisma.stockBalance.findUnique({ where: { ingredientId_branchId: { ingredientId: ingredient.id, branchId: branch.id } } })
  expect(Number(after.quantity)).toBe(Number(before.quantity))
})

test('a cashier cannot open finances or sell at another branch', async () => {
  const finance = await request(app).get('/api/expenses').set('Cookie', cashierCookie)
  expect(finance.status).toBe(403)
  const saleAtOther = await request(app)
    .post('/api/orders/checkout')
    .set('Cookie', cashierCookie)
    .set('Idempotency-Key', `other-${Date.now()}`)
    .send({
      branchId: otherBranch.id,
      orderType: 'DINE_IN',
      items: [{ productId: product.id, quantity: 1 }],
      payment: { method: 'CASH', tendered: 100 },
    })
  expect(saleAtOther.status).toBe(403)
})
