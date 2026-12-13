import prisma, { Prisma } from '../lib/prisma.js'
import { asyncHandler, pageParams } from '../lib/http.js'
import { HttpError } from '../lib/errors.js'
import { parse, z } from '../lib/validate.js'
import { requirePermission } from '../middleware/auth.js'
import { assertBranch, branchWhere } from '../lib/access.js'
import { resolvePhotoInput } from '../lib/photos.js'
import { theoreticalCost } from '../services/pricing.js'
import { audit } from '../services/audit.js'
import { roundMoney } from '../lib/units.js'

const productInclude = {
  category: true,
  sizes: true,
  branches: true,
  roastBatch: true,
  modifierGroups: { include: { group: { include: { options: true } } } },
  recipe: {
    include: {
      revisions: {
        orderBy: { version: 'desc' },
        include: { items: { include: { ingredient: true } } },
      },
    },
  },
}

const recipeItemSchema = z.object({
  ingredientId: z.string(),
  quantity: z.number().positive('Quantity must be greater than zero.'),
  unit: z.enum(['g', 'kg', 'ml', 'l', 'unit']),
  scales: z.boolean().optional(),
  appliesTo: z.enum(['ALWAYS', 'DINE_IN', 'TAKEAWAY']).optional(),
})

const productSchema = z.object({
  name: z.string().min(2, 'Enter the product name.'),
  nameAr: z.string().min(2, 'Enter the Arabic name.'),
  sku: z.string().min(2, 'Enter a SKU.'),
  barcode: z.string().optional().nullable(),
  description: z.string().optional().default(''),
  descriptionAr: z.string().optional().default(''),
  categoryId: z.string(),
  price: z.number().positive('Enter a selling price.'),
  taxExempt: z.boolean().optional(),
  active: z.boolean().optional(),
  tracksRecipe: z.boolean().optional(),
  imageUrl: z.string().optional().nullable(),
  roastBatchId: z.string().optional().nullable(),
  sizes: z.array(z.object({
    key: z.string(),
    name: z.string(),
    nameAr: z.string(),
    priceDelta: z.number(),
    factor: z.number().positive(),
    isDefault: z.boolean().optional(),
  })).optional(),
  modifierGroupIds: z.array(z.string()).optional(),
  branchAvailability: z.array(z.object({
    branchId: z.string(),
    available: z.boolean(),
    price: z.number().positive().nullable().optional(),
  })).optional(),
  recipe: z.object({
    notes: z.string().optional().nullable(),
    items: z.array(recipeItemSchema),
  }).optional().nullable(),
})

function money(value) {
  return new Prisma.Decimal(roundMoney(value).toFixed(2))
}

async function costFor(product) {
  const revision = product.recipe?.revisions?.find((row) => row.isCurrent) || product.recipe?.revisions?.[0]
  if (!revision) return 0
  const ingredients = await prisma.ingredient.findMany({
    where: { id: { in: revision.items.map((item) => item.ingredientId) } },
  })
  const map = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]))
  const size = product.sizes?.find((row) => row.isDefault)
  return roundMoney(theoreticalCost(revision.items, map, size ? Number(size.factor) : 1))
}

async function saveRecipe(tx, productId, recipe) {
  if (!recipe) return
  let record = await tx.recipe.findUnique({ where: { productId } })
  if (!record) record = await tx.recipe.create({ data: { productId, name: 'Recipe' } })
  const latest = await tx.recipeRevision.findFirst({ where: { recipeId: record.id }, orderBy: { version: 'desc' } })
  await tx.recipeRevision.updateMany({ where: { recipeId: record.id }, data: { isCurrent: false } })
  await tx.recipeRevision.create({
    data: {
      recipeId: record.id,
      version: (latest?.version || 0) + 1,
      notes: recipe.notes || null,
      isCurrent: true,
      items: {
        create: recipe.items.map((item) => ({
          ingredientId: item.ingredientId,
          quantity: new Prisma.Decimal(item.quantity),
          unit: item.unit,
          scales: item.scales !== false,
          appliesTo: item.appliesTo || 'ALWAYS',
        })),
      },
    },
  })
}

function nestedProduct(body) {
  return {
    sizes: body.sizes ? {
      create: body.sizes.map((size) => ({
        key: size.key,
        name: size.name,
        nameAr: size.nameAr,
        priceDelta: money(size.priceDelta),
        factor: new Prisma.Decimal(size.factor),
        isDefault: Boolean(size.isDefault),
      })),
    } : undefined,
    modifierGroups: body.modifierGroupIds ? {
      create: body.modifierGroupIds.map((groupId) => ({ groupId })),
    } : undefined,
    branches: body.branchAvailability ? {
      create: body.branchAvailability.map((row) => ({
        branchId: row.branchId,
        available: row.available,
        price: row.price == null ? null : money(row.price),
      })),
    } : undefined,
  }
}

export function catalogRouter(router) {
  router.get('/categories', requirePermission('dashboard.view'), asyncHandler(async (req, res) => {
    const categories = await prisma.category.findMany({ orderBy: { sortOrder: 'asc' }, include: { _count: { select: { products: true } } } })
    res.json({ data: categories })
  }))

  router.post('/categories', requirePermission('products.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      name: z.string().min(2),
      nameAr: z.string().min(2),
      slug: z.string().min(2),
    }), req.body)
    const last = await prisma.category.findFirst({ orderBy: { sortOrder: 'desc' } })
    const category = await prisma.category.create({ data: { ...body, sortOrder: (last?.sortOrder || 0) + 1 } })
    res.status(201).json(category)
  }))

  router.patch('/categories/reorder', requirePermission('products.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({ ids: z.array(z.string()).min(1) }), req.body)
    await prisma.$transaction(body.ids.map((id, index) => prisma.category.update({ where: { id }, data: { sortOrder: index + 1 } })))
    res.json({ ok: true })
  }))

  router.get('/modifier-groups', requirePermission('products.manage'), asyncHandler(async (req, res) => {
    const groups = await prisma.modifierGroup.findMany({ include: { options: true }, orderBy: { name: 'asc' } })
    res.json({ data: groups })
  }))

  router.get('/products', requirePermission('dashboard.view'), asyncHandler(async (req, res) => {
    const { page, pageSize, skip, take } = pageParams(req.query)
    const branchId = req.query.branchId && req.query.branchId !== 'all' ? assertBranch(req.user, req.query.branchId) : null
    const search = req.query.search
      ? {
          OR: [
            { name: { contains: req.query.search, mode: 'insensitive' } },
            { nameAr: { contains: req.query.search, mode: 'insensitive' } },
            { sku: { contains: req.query.search, mode: 'insensitive' } },
            { barcode: { contains: req.query.search, mode: 'insensitive' } },
          ],
        }
      : null
    const availability = branchId
      ? {
          OR: [
            { branches: { none: {} } },
            { branches: { some: { branchId, available: true } } },
          ],
        }
      : null
    const where = {
      AND: [
        req.query.includeInactive === 'true' ? {} : { active: true },
        req.query.categoryId ? { categoryId: req.query.categoryId } : {},
        search || {},
        availability || {},
      ],
    }
    const [total, products, sold] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({ where, include: productInclude, orderBy: { name: 'asc' }, skip, take }),
      prisma.orderItem.groupBy({
        by: ['productId'],
        _sum: { quantity: true, lineTotal: true },
        where: { order: { status: 'COMPLETED', createdAt: { gte: new Date(Date.now() - 30 * 86400000) } } },
      }),
    ])
    const soldMap = new Map(sold.map((row) => [row.productId, row]))
    const data = []
    for (const product of products) {
      const cost = await costFor(product)
      const price = Number(product.price)
      const margin = price ? ((price - cost) / price) * 100 : 0
      data.push({
        ...product,
        recipeCost: cost,
        margin: roundMoney(margin),
        soldQuantity: soldMap.get(product.id)?._sum.quantity || 0,
      })
    }
    res.json({ data, page, pageSize, total })
  }))

  router.get('/products/:id', requirePermission('dashboard.view'), asyncHandler(async (req, res) => {
    const product = await prisma.product.findUnique({ where: { id: req.params.id }, include: productInclude })
    if (!product) throw new HttpError(404, 'Product not found.')
    const recipeCost = await costFor(product)
    res.json({ ...product, recipeCost, margin: product.price ? roundMoney(((Number(product.price) - recipeCost) / Number(product.price)) * 100) : 0 })
  }))

  router.post('/products', requirePermission('products.manage'), asyncHandler(async (req, res) => {
    const body = parse(productSchema, req.body)
    const imageUrl = body.imageUrl === undefined ? null : resolvePhotoInput(body.imageUrl)
    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          name: body.name,
          nameAr: body.nameAr,
          sku: body.sku,
          barcode: body.barcode || null,
          description: body.description || '',
          descriptionAr: body.descriptionAr || '',
          categoryId: body.categoryId,
          price: money(body.price),
          taxExempt: Boolean(body.taxExempt),
          active: body.active !== false,
          tracksRecipe: body.tracksRecipe !== false,
          imageUrl,
          roastBatchId: body.roastBatchId || null,
          ...nestedProduct(body),
        },
      })
      await saveRecipe(tx, created.id, body.recipe)
      return tx.product.findUnique({ where: { id: created.id }, include: productInclude })
    })
    const recipeCost = await costFor(product)
    await prisma.product.update({ where: { id: product.id }, data: { costPrice: money(recipeCost) } })
    await audit({ userId: req.user.id, action: 'CREATE', entity: 'Product', entityId: product.id })
    res.status(201).json({ ...product, recipeCost })
  }))

  router.patch('/products/:id', requirePermission('products.manage'), asyncHandler(async (req, res) => {
    const body = parse(productSchema.partial(), req.body)
    const imageUrl = body.imageUrl === undefined ? undefined : resolvePhotoInput(body.imageUrl)
    const product = await prisma.$transaction(async (tx) => {
      if (body.sizes) await tx.productSize.deleteMany({ where: { productId: req.params.id } })
      if (body.modifierGroupIds) await tx.productModifierGroup.deleteMany({ where: { productId: req.params.id } })
      if (body.branchAvailability) await tx.productBranch.deleteMany({ where: { productId: req.params.id } })
      await tx.product.update({
        where: { id: req.params.id },
        data: {
          ...(body.name ? { name: body.name } : {}),
          ...(body.nameAr ? { nameAr: body.nameAr } : {}),
          ...(body.sku ? { sku: body.sku } : {}),
          ...(body.barcode !== undefined ? { barcode: body.barcode || null } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.descriptionAr !== undefined ? { descriptionAr: body.descriptionAr } : {}),
          ...(body.categoryId ? { categoryId: body.categoryId } : {}),
          ...(body.price != null ? { price: money(body.price) } : {}),
          ...(body.taxExempt != null ? { taxExempt: body.taxExempt } : {}),
          ...(body.active != null ? { active: body.active } : {}),
          ...(body.tracksRecipe != null ? { tracksRecipe: body.tracksRecipe } : {}),
          ...(imageUrl !== undefined ? { imageUrl } : {}),
          ...(body.roastBatchId !== undefined ? { roastBatchId: body.roastBatchId || null } : {}),
          ...nestedProduct(body),
        },
      })
      if (body.recipe) await saveRecipe(tx, req.params.id, body.recipe)
      return tx.product.findUnique({ where: { id: req.params.id }, include: productInclude })
    })
    const recipeCost = await costFor(product)
    const updated = await prisma.product.update({ where: { id: product.id }, data: { costPrice: money(recipeCost) }, include: productInclude })
    await audit({ userId: req.user.id, action: 'UPDATE', entity: 'Product', entityId: product.id, metadata: { price: body.price } })
    res.json({ ...updated, recipeCost })
  }))

  router.post('/products/:id/duplicate', requirePermission('products.manage'), asyncHandler(async (req, res) => {
    const source = await prisma.product.findUnique({ where: { id: req.params.id }, include: productInclude })
    if (!source) throw new HttpError(404, 'Product not found.')
    const copy = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          name: `${source.name} copy`,
          nameAr: `${source.nameAr} نسخة`,
          sku: `${source.sku}-COPY-${Date.now().toString().slice(-4)}`,
          barcode: null,
          description: source.description,
          descriptionAr: source.descriptionAr,
          categoryId: source.categoryId,
          price: source.price,
          taxExempt: source.taxExempt,
          active: false,
          tracksRecipe: source.tracksRecipe,
          imageUrl: source.imageUrl,
          roastBatchId: source.roastBatchId,
          sizes: { create: source.sizes.map(({ key, name, nameAr, priceDelta, factor, isDefault }) => ({ key, name, nameAr, priceDelta, factor, isDefault })) },
          modifierGroups: { create: source.modifierGroups.map((link) => ({ groupId: link.groupId })) },
          branches: { create: source.branches.map(({ branchId, available, price }) => ({ branchId, available, price })) },
        },
      })
      const current = source.recipe?.revisions?.find((row) => row.isCurrent)
      if (current) {
        await saveRecipe(tx, created.id, {
          notes: 'Copied recipe',
          items: current.items.map((item) => ({
            ingredientId: item.ingredientId,
            quantity: Number(item.quantity),
            unit: item.unit,
            scales: item.scales,
            appliesTo: item.appliesTo,
          })),
        })
      }
      return created
    })
    res.status(201).json(copy)
  }))

  router.post('/products/bulk-price', requirePermission('products.manage'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      productIds: z.array(z.string()).min(1, 'Choose at least one product.'),
      mode: z.enum(['percent', 'amount']),
      value: z.number(),
    }), req.body)
    const products = await prisma.product.findMany({ where: { id: { in: body.productIds } } })
    await prisma.$transaction(products.map((product) => {
      const next = body.mode === 'percent'
        ? Number(product.price) * (1 + body.value / 100)
        : Number(product.price) + body.value
      if (next <= 0) throw new HttpError(400, `${product.name} would cost nothing or less.`)
      return prisma.product.update({ where: { id: product.id }, data: { price: money(next) } })
    }))
    await audit({ userId: req.user.id, action: 'BULK_PRICE', entity: 'Product', metadata: body })
    res.json({ updated: products.length })
  }))

  router.get('/ingredients', requirePermission('inventory.view'), asyncHandler(async (req, res) => {
    const ingredients = await prisma.ingredient.findMany({
      where: { active: req.query.includeInactive === 'true' ? undefined : true },
      include: { supplier: true, balances: true },
      orderBy: { name: 'asc' },
    })
    res.json({ data: ingredients })
  }))

  router.post('/ingredients', requirePermission('inventory.adjust'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      name: z.string().min(2),
      nameAr: z.string().min(2),
      sku: z.string().min(2),
      category: z.string().min(2),
      unit: z.enum(['g', 'kg', 'ml', 'l', 'unit']),
      minStock: z.number().min(0),
      reorderPoint: z.number().min(0),
      safetyStock: z.number().min(0).optional(),
      averageUnitCost: z.number().min(0),
      supplierId: z.string().optional().nullable(),
      branchIds: z.array(z.string()).min(1, 'Choose at least one branch.'),
    }), req.body)
    body.branchIds.forEach((id) => assertBranch(req.user, id))
    const ingredient = await prisma.ingredient.create({
      data: {
        name: body.name,
        nameAr: body.nameAr,
        sku: body.sku,
        category: body.category,
        unit: body.unit,
        minStock: body.minStock,
        reorderPoint: body.reorderPoint,
        safetyStock: body.safetyStock || 0,
        averageUnitCost: body.averageUnitCost,
        supplierId: body.supplierId || null,
        balances: { create: body.branchIds.map((branchId) => ({ branchId, quantity: 0 })) },
      },
    })
    res.status(201).json(ingredient)
  }))

  router.patch('/ingredients/:id', requirePermission('inventory.adjust'), asyncHandler(async (req, res) => {
    const body = parse(z.object({
      name: z.string().min(2).optional(),
      nameAr: z.string().min(2).optional(),
      category: z.string().optional(),
      minStock: z.number().min(0).optional(),
      reorderPoint: z.number().min(0).optional(),
      safetyStock: z.number().min(0).optional(),
      supplierId: z.string().nullable().optional(),
      active: z.boolean().optional(),
    }), req.body)
    const ingredient = await prisma.ingredient.update({ where: { id: req.params.id }, data: body })
    res.json(ingredient)
  }))

  router.get('/recipes', requirePermission('recipes.manage'), asyncHandler(async (req, res) => {
    const recipes = await prisma.recipe.findMany({
      where: req.query.productId ? { productId: req.query.productId } : {},
      include: { product: true, revisions: { orderBy: { version: 'desc' }, include: { items: { include: { ingredient: true } } } } },
    })
    res.json({ data: recipes })
  }))
}

export { productInclude }
