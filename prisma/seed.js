import 'dotenv/config'
import bcrypt from 'bcryptjs'
import prisma from '../server/lib/prisma.js'
import { checkoutOrder, logWaste } from '../server/services/checkout.js'
import { zonedParts, addDays, zonedTimeToUtc } from '../server/lib/dates.js'

if (process.env.NODE_ENV === 'production' && process.env.SEED_DEMO !== 'true') {
  console.error('Refusing to seed demonstration data in production.')
  process.exit(1)
}

const PERMISSIONS = [
  ['dashboard.view', 'View the overview'],
  ['pos.checkout', 'Take orders and payments'],
  ['pos.discount', 'Apply a discount'],
  ['pos.void', 'Void a completed sale'],
  ['pos.refund', 'Refund a sale'],
  ['orders.view', 'View orders'],
  ['products.manage', 'Manage the menu'],
  ['recipes.manage', 'Manage recipes'],
  ['inventory.view', 'View stock'],
  ['inventory.adjust', 'Change stock'],
  ['inventory.count.approve', 'Approve stock counts'],
  ['employees.view', 'View employees'],
  ['employees.manage', 'Manage employees'],
  ['employees.sensitive', 'View wages'],
  ['shifts.manage', 'Manage shifts'],
  ['branches.manage', 'Manage branches'],
  ['suppliers.manage', 'Manage suppliers'],
  ['purchasing.approve', 'Approve purchase orders'],
  ['finance.view', 'View finances'],
  ['finance.manage', 'Record expenses'],
  ['reports.view', 'View reports'],
  ['targets.manage', 'Manage targets'],
  ['roastery.manage', 'Manage roasting'],
  ['equipment.manage', 'Manage equipment'],
  ['settings.manage', 'Manage settings'],
]

const POS_KEYS = ['pos.checkout', 'pos.discount', 'pos.void', 'pos.refund']

const ROLE_KEYS = {
  // Super Admin sees every non-POS capability by default. POS is granted only via Settings → Permissions.
  SUPER_ADMIN: PERMISSIONS.map(([key]) => key).filter((key) => !POS_KEYS.includes(key)),
  BRANCH_MANAGER: PERMISSIONS.map(([key]) => key).filter((key) => !['settings.manage', 'branches.manage'].includes(key)),
  HEAD_BARISTA: ['dashboard.view', 'pos.checkout', 'pos.discount', 'orders.view', 'products.manage', 'recipes.manage', 'inventory.view', 'inventory.adjust', 'equipment.manage', 'roastery.manage'],
  CASHIER: ['dashboard.view', 'pos.checkout', 'pos.discount', 'orders.view', 'inventory.view'],
  WAREHOUSE_MANAGER: ['dashboard.view', 'orders.view', 'inventory.view', 'inventory.adjust', 'inventory.count.approve', 'suppliers.manage', 'purchasing.approve', 'roastery.manage', 'reports.view'],
}

function avatarFor(name) {
  return `https://api.dicebear.com/7.x/notionists/svg?seed=${encodeURIComponent(name)}&backgroundColor=e7cbb8`
}

/** Royalty-free Unsplash thumbs (auto format + crop). */
const PHOTO = {
  branchZamalek: 'https://images.unsplash.com/photo-1554118811-1e0d58224f24?auto=format&fit=crop&w=800&q=70',
  branchNewCairo: 'https://images.unsplash.com/photo-1442512595331-e89e73853f31?auto=format&fit=crop&w=800&q=70',
  espresso: 'https://images.unsplash.com/photo-1510590337019-5ef8d3d32116?auto=format&fit=crop&w=400&q=60',
  cappuccino: 'https://images.unsplash.com/photo-1572442388796-11668a67e53d?auto=format&fit=crop&w=400&q=60',
  latte: 'https://images.unsplash.com/photo-1561882468-9110e03e0f78?auto=format&fit=crop&w=400&q=60',
  iced: 'https://images.unsplash.com/photo-1517701604599-bb29b565090c?auto=format&fit=crop&w=400&q=60',
  matcha: 'https://images.unsplash.com/photo-1515823064-d6e0c04616a7?auto=format&fit=crop&w=400&q=60',
  pastry: 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=400&q=60',
  retail: 'https://images.unsplash.com/photo-1559056199-641a0ac8b55e?auto=format&fit=crop&w=400&q=60',
  brew: 'https://images.unsplash.com/photo-1497935586351-b67a49e012bf?auto=format&fit=crop&w=400&q=60',
  tea: 'https://images.unsplash.com/photo-1576092768241-dec231879fc3?auto=format&fit=crop&w=400&q=60',
  juice: 'https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?auto=format&fit=crop&w=400&q=60',
  chocolate: 'https://images.unsplash.com/photo-1542990253-0d0f5be5f0ed?auto=format&fit=crop&w=400&q=60',
  merchandise: 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=400&q=60',
  espressoMachine: 'https://images.unsplash.com/photo-1498804103079-a6351b050096?auto=format&fit=crop&w=400&q=60',
  grinder: 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=400&q=60',
  filter: 'https://images.unsplash.com/photo-1522047584239-42c1ce12e8b0?auto=format&fit=crop&w=400&q=60',
  fridge: 'https://images.unsplash.com/photo-1571175443880-49e1d25b2bc5?auto=format&fit=crop&w=400&q=60',
}

const PRODUCT_PHOTOS = {
  'ESP-ESP': PHOTO.espresso,
  'ESP-AME': PHOTO.espresso,
  'ESP-CAP': PHOTO.cappuccino,
  'ESP-LAT': PHOTO.latte,
  'ESP-SPAN': PHOTO.latte,
  'ESP-FLAT': PHOTO.latte,
  'BRW-V60': PHOTO.brew,
  'BRW-CHEM': PHOTO.brew,
  'CLD-LAT': PHOTO.iced,
  'CLD-BREW': PHOTO.iced,
  'NC-CHOC': PHOTO.chocolate,
  'NC-OJ': PHOTO.juice,
  'TEA-MAT': PHOTO.matcha,
  'TEA-MOR': PHOTO.tea,
  'FOOD-CRO': PHOTO.pastry,
  'FOOD-BAN': PHOTO.pastry,
  'RET-HOUSE': PHOTO.retail,
  'RET-ETH': PHOTO.retail,
  'MER-CUP': PHOTO.merchandise,
}

const HOURS = Object.fromEntries(['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'].map((day) => [day, { open: '08:00', close: '23:00' }]))

function mulberry32(seed) {
  let value = seed
  return () => {
    value |= 0
    value = (value + 0x6d2b79f5) | 0
    let t = Math.imul(value ^ (value >>> 15), 1 | value)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const drinkSizes = [
  { key: 'S', name: 'Small', nameAr: 'صغير', priceDelta: -10, factor: 0.85, isDefault: false },
  { key: 'M', name: 'Medium', nameAr: 'وسط', priceDelta: 0, factor: 1, isDefault: true },
  { key: 'L', name: 'Large', nameAr: 'كبير', priceDelta: 15, factor: 1.2, isDefault: false },
]

async function main() {
  const tables = await prisma.$queryRawUnsafe(`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `)
  for (const row of tables) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "${row.tablename}" CASCADE`)
  }

  await prisma.businessSettings.create({
    data: {
      id: 'default',
      businessName: 'Amara Coffee',
      businessNameAr: 'قهوة أمارا',
      currency: 'EGP',
      taxRate: 0.14,
      taxName: 'VAT',
      demoMode: true,
      maxDiscountPercent: 15,
      varianceApprovalPercent: 5,
      pointsPerCurrency: 0.1,
      freshnessDegassingDays: 5,
      freshnessPeakDays: 21,
      freshnessAgingDays: 45,
      blockExpiredSales: true,
      allowNegativeStock: false,
      targetRedistribution: 'none',
      paymentMethods: ['CASH', 'CARD', 'INSTAPAY', 'OTHER'],
      eReceiptStatus: 'NOT_CONNECTED',
    },
  })

  const permissionRows = {}
  for (const [key, label] of PERMISSIONS) {
    permissionRows[key] = await prisma.permission.create({ data: { key, label } })
  }
  const roles = {}
  for (const [key, keys] of Object.entries(ROLE_KEYS)) {
    roles[key] = await prisma.role.create({
      data: {
        key,
        name: key.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()),
        permissions: { create: keys.map((permission) => ({ permissionId: permissionRows[permission].id })) },
      },
    })
  }

  const zamalek = await prisma.branch.create({
    data: {
      code: 'ZM',
      name: 'Zamalek',
      nameAr: 'الزمالك',
      address: '12 Brazil Street, Zamalek',
      city: 'Cairo',
      phone: '02 2736 1100',
      email: 'zamalek@amara.cafe',
      photoUrl: PHOTO.branchZamalek,
      taxRate: 0.14,
      openingHours: HOURS,
      terminals: { create: [{ name: 'Front counter' }, { name: 'Terrace' }] },
    },
  })
  const newCairo = await prisma.branch.create({
    data: {
      code: 'NC',
      name: 'New Cairo',
      nameAr: 'القاهرة الجديدة',
      address: '90 Street, Fifth Settlement',
      city: 'Cairo',
      phone: '02 2560 4400',
      email: 'newcairo@amara.cafe',
      photoUrl: PHOTO.branchNewCairo,
      taxRate: 0.14,
      openingHours: HOURS,
      terminals: { create: [{ name: 'Front counter' }] },
    },
  })
  const branches = [zamalek, newCairo]
  const passwordHash = await bcrypt.hash('Demo1234!', 10)

  async function makeUser({ email, name, role, branchIds, manager }) {
    return prisma.user.create({
      data: {
        email,
        name,
        photoUrl: avatarFor(name),
        passwordHash,
        roleId: roles[role].id,
        branches: { create: branchIds.map((branchId) => ({ branchId, isManager: Boolean(manager) })) },
      },
    })
  }

  const amira = await makeUser({ email: 'amira.hassan@amara.cafe', name: 'Amira Hassan', role: 'SUPER_ADMIN', branchIds: branches.map((branch) => branch.id), manager: true })
  const karim = await makeUser({ email: 'karim.nabil@amara.cafe', name: 'Karim Nabil', role: 'BRANCH_MANAGER', branchIds: [zamalek.id], manager: true })
  const nour = await makeUser({ email: 'nour.fathy@amara.cafe', name: 'Nour Fathy', role: 'HEAD_BARISTA', branchIds: [zamalek.id] })
  const omar = await makeUser({ email: 'omar.said@amara.cafe', name: 'Omar Said', role: 'CASHIER', branchIds: [zamalek.id] })
  const layla = await makeUser({ email: 'layla.adel@amara.cafe', name: 'Layla Adel', role: 'CASHIER', branchIds: [newCairo.id] })
  const hala = await makeUser({ email: 'hala.magdy@amara.cafe', name: 'Hala Magdy', role: 'WAREHOUSE_MANAGER', branchIds: branches.map((branch) => branch.id) })

  const staff = [
    [amira, 'Owner', '0100 111 0001', 0, '1111', zamalek.id],
    [karim, 'Branch manager', '0100 111 0002', 80, '1470', zamalek.id],
    [nour, 'Head barista', '0100 111 0003', 60, '3691', zamalek.id],
    [omar, 'Cashier', '0100 111 0004', 45, '2580', zamalek.id],
    [layla, 'Cashier', '0100 111 0005', 45, '2468', newCairo.id],
    [hala, 'Roastery and store', '0100 111 0006', 70, '8024', zamalek.id],
  ]
  const employees = {}
  for (const [user, title, phone, wage, pin, branchId] of staff) {
    employees[user.email] = await prisma.employee.create({
      data: {
        userId: user.id,
        name: user.name,
        title,
        phone,
        email: user.email,
        photoUrl: user.photoUrl,
        branchId,
        hourlyCost: wage || null,
        pinHash: await bcrypt.hash(pin, 10),
        hiredAt: new Date('2024-03-01'),
      },
    })
  }

  const origin = await prisma.supplier.create({
    data: {
      name: 'Origin Nile Trading',
      contactName: 'Youssef Adel',
      phone: '0100 222 1001',
      email: 'orders@originnile.co',
      paymentTerms: '14 days',
      leadTimeDays: 5,
      balance: 18600,
      branches: { create: branches.map((branch) => ({ branchId: branch.id })) },
    },
  })
  const dairy = await prisma.supplier.create({
    data: {
      name: 'Delta Dairy',
      contactName: 'Mariam Lotfy',
      phone: '0100 222 1002',
      email: 'hello@deltadairy.co',
      paymentTerms: 'Cash on delivery',
      leadTimeDays: 1,
      balance: 2400,
      branches: { create: branches.map((branch) => ({ branchId: branch.id })) },
    },
  })

  const ingredientDefs = [
    ['BEANS-ESP', 'Espresso beans', 'حبوب الإسبريسو', 'Coffee', 'kg', 2, 3, 1, 900, origin.id],
    ['BEANS-FILTER', 'Filter beans', 'حبوب التقطير', 'Coffee', 'kg', 1, 2, 0.5, 850, origin.id],
    ['BEANS-ETH', 'Ethiopia beans', 'حبوب إثيوبيا', 'Coffee', 'kg', 1, 1.5, 0.5, 1100, origin.id],
    ['MILK', 'Milk', 'لبن', 'Dairy', 'l', 8, 12, 4, 40, dairy.id],
    ['OAT', 'Oat milk', 'لبن الشوفان', 'Dairy', 'l', 5, 6, 2, 90, dairy.id],
    ['CONDENSED', 'Condensed milk', 'لبن مكثف', 'Dairy', 'l', 2, 3, 1, 90, dairy.id],
    ['CUP', 'Paper cup', 'كوب ورقي', 'Packaging', 'unit', 150, 250, 100, 4, dairy.id],
    ['LID', 'Cup lid', 'غطاء', 'Packaging', 'unit', 150, 250, 100, 0.75, dairy.id],
    ['SYRUP-VAN', 'Vanilla syrup', 'سيرب فانيليا', 'Syrup', 'l', 1, 1.5, 0.5, 60, dairy.id],
    ['SYRUP-CAR', 'Caramel syrup', 'سيرب كراميل', 'Syrup', 'l', 1, 1.5, 0.5, 60, dairy.id],
    ['COCOA', 'Cocoa', 'كاكاو', 'Dry goods', 'kg', 0.4, 0.8, 0.2, 220, origin.id],
    ['MATCHA', 'Matcha', 'ماتشا', 'Dry goods', 'kg', 0.4, 0.6, 0.2, 900, origin.id],
    ['TEA', 'Black tea', 'شاي', 'Dry goods', 'kg', 0.3, 0.5, 0.2, 180, origin.id],
    ['JUICE', 'Orange juice', 'عصير برتقال', 'Cold', 'l', 4, 6, 2, 40, dairy.id],
    ['CROISSANT', 'Croissant', 'كرواسون', 'Food', 'unit', 12, 20, 8, 18, dairy.id],
    ['BANANA', 'Banana bread', 'خبز الموز', 'Food', 'unit', 8, 12, 4, 16, dairy.id],
    ['BAG-HOUSE', 'House espresso bag', 'كيس الإسبريسو', 'Retail', 'unit', 8, 12, 4, 140, origin.id],
    ['BAG-ETH', 'Ethiopia bag', 'كيس إثيوبيا', 'Retail', 'unit', 6, 8, 3, 190, origin.id],
    ['CERAMIC', 'Ceramic cup', 'كوب سيراميك', 'Merchandise', 'unit', 4, 6, 2, 120, origin.id],
  ]
  const ingredients = {}
  for (const [sku, name, nameAr, category, unit, minStock, reorderPoint, safetyStock, cost, supplierId] of ingredientDefs) {
    ingredients[sku] = await prisma.ingredient.create({
      data: { sku, name, nameAr, category, unit, minStock, reorderPoint, safetyStock, averageUnitCost: cost, supplierId },
    })
  }

  const stockPlan = {
    [zamalek.id]: { 'BEANS-ESP': 12, 'BEANS-FILTER': 6, 'BEANS-ETH': 4, MILK: 80, OAT: 10, CONDENSED: 10, CUP: 1500, LID: 1500, 'SYRUP-VAN': 0, 'SYRUP-CAR': 4, COCOA: 3, MATCHA: 2, TEA: 1, JUICE: 20, CROISSANT: 120, BANANA: 80, 'BAG-HOUSE': 60, 'BAG-ETH': 40, CERAMIC: 40 },
    [newCairo.id]: { 'BEANS-ESP': 12, 'BEANS-FILTER': 6, 'BEANS-ETH': 4, MILK: 80, OAT: 10, CONDENSED: 10, CUP: 1500, LID: 1500, 'SYRUP-VAN': 4, 'SYRUP-CAR': 4, COCOA: 3, MATCHA: 2, TEA: 1, JUICE: 20, CROISSANT: 120, BANANA: 80, 'BAG-HOUSE': 60, 'BAG-ETH': 40, CERAMIC: 40 },
  }
  for (const branch of branches) {
    for (const [sku, quantity] of Object.entries(stockPlan[branch.id])) {
      const ingredient = ingredients[sku]
      await prisma.stockBalance.create({ data: { ingredientId: ingredient.id, branchId: branch.id, quantity, location: ingredient.category === 'Coffee' ? 'Roastery shelf' : 'Main store' } })
      const expiring = sku === 'MILK'
      await prisma.stockLot.create({
        data: {
          ingredientId: ingredient.id,
          branchId: branch.id,
          lotNumber: `${sku}-${branch.code}-OPEN`,
          quantity: expiring ? Math.min(4, quantity) : quantity,
          unitCost: ingredient.averageUnitCost,
          expiresAt: expiring ? new Date(Date.now() + 3 * 86400000) : null,
          location: 'Main store',
        },
      })
      if (expiring && quantity > 4) {
        await prisma.stockLot.create({
          data: {
            ingredientId: ingredient.id,
            branchId: branch.id,
            lotNumber: `${sku}-${branch.code}-BULK`,
            quantity: quantity - 4,
            unitCost: ingredient.averageUnitCost,
            location: 'Walk-in fridge',
          },
        })
      }
      await prisma.stockMovement.create({
        data: {
          ingredientId: ingredient.id,
          branchId: branch.id,
          type: 'OPENING',
          quantity,
          unit: ingredient.unit,
          unitCost: ingredient.averageUnitCost,
          reason: 'Opening balance for demonstration data',
          referenceType: 'SEED',
          createdById: amira.id,
        },
      })
    }
  }

  async function option(groupId, key, name, nameAr, priceDelta, deltas = []) {
    return prisma.modifierOption.create({
      data: {
        groupId,
        key,
        name,
        nameAr,
        priceDelta,
        deltas: { create: deltas.map((delta) => ({ ingredientId: ingredients[delta[0]].id, quantity: delta[1], unit: delta[2], scales: delta[3] !== false })) },
      },
    })
  }
  const milk = await prisma.modifierGroup.create({ data: { key: 'milk', name: 'Milk', nameAr: 'اللبن', required: true } })
  const temperature = await prisma.modifierGroup.create({ data: { key: 'temperature', name: 'Temperature', nameAr: 'الحرارة', required: false } })
  const shot = await prisma.modifierGroup.create({ data: { key: 'shot', name: 'Extra shot', nameAr: 'شوت إضافي', required: false } })
  const syrup = await prisma.modifierGroup.create({ data: { key: 'syrup', name: 'Syrup', nameAr: 'السيرب', required: false } })
  const beans = await prisma.modifierGroup.create({ data: { key: 'beans', name: 'Coffee beans', nameAr: 'حبوب القهوة', required: false } })
  await option(milk.id, 'whole', 'Whole milk', 'لبن كامل', 0)
  await option(milk.id, 'oat', 'Oat milk', 'لبن شوفان', 8, [['MILK', -180, 'ml', true], ['OAT', 180, 'ml', true]])
  await option(milk.id, 'none', 'No milk', 'بدون لبن', 0, [['MILK', -180, 'ml', true]])
  await option(temperature.id, 'hot', 'Hot', 'ساخن', 0)
  await option(temperature.id, 'iced', 'Iced', 'مثلج', 0)
  await option(shot.id, 'extra', 'Extra shot', 'شوت إضافي', 15, [['BEANS-ESP', 9, 'g', false]])
  await option(syrup.id, 'none', 'No syrup', 'بدون سيرب', 0)
  await option(syrup.id, 'vanilla', 'Vanilla', 'فانيليا', 10, [['SYRUP-VAN', 15, 'ml', false]])
  await option(syrup.id, 'caramel', 'Caramel', 'كراميل', 10, [['SYRUP-CAR', 15, 'ml', false]])
  await option(beans.id, 'house', 'House espresso', 'إسبريسو البيت', 0)
  await option(beans.id, 'ethiopia', 'Ethiopia', 'إثيوبيا', 15, [['BEANS-ESP', -18, 'g', true], ['BEANS-ETH', 18, 'g', true]])
  const groups = { milk, temperature, shot, syrup, beans }

  const categories = {}
  const categoryDefs = [
    ['espresso', 'Espresso', 'إسبريسو'],
    ['manual-brew', 'Manual Brew', 'تقطير'],
    ['cold-coffee', 'Cold Coffee', 'قهوة باردة'],
    ['non-coffee', 'Non-Coffee', 'بدون قهوة'],
    ['tea-matcha', 'Tea & Matcha', 'شاي وماتشا'],
    ['food', 'Food', 'طعام'],
    ['retail-beans', 'Retail Coffee Beans', 'حبوب للبيع'],
    ['merchandise', 'Merchandise', 'منتجات'],
  ]
  for (const [index, [slug, name, nameAr]] of categoryDefs.entries()) {
    categories[slug] = await prisma.category.create({ data: { slug, name, nameAr, sortOrder: index + 1 } })
  }

  const cup = (sku, qty = 1) => [sku, qty, 'unit', false, 'ALWAYS']
  const lid = ['LID', 1, 'unit', false, 'TAKEAWAY']
  const products = [
    ['ESP-ESP', 'Espresso', 'إسبريسو', 'espresso', 55, ['shot'], false, [['BEANS-ESP', 18, 'g', true, 'ALWAYS'], cup('CUP')], 'double'],
    ['ESP-AME', 'Americano', 'أمريكانو', 'espresso', 50, ['temperature', 'shot', 'syrup'], true, [['BEANS-ESP', 18, 'g', true, 'ALWAYS'], cup('CUP'), lid]],
    ['ESP-CAP', 'Cappuccino', 'كابتشينو', 'espresso', 70, ['milk', 'temperature', 'shot', 'syrup'], true, [['BEANS-ESP', 18, 'g', true, 'ALWAYS'], ['MILK', 150, 'ml', true, 'ALWAYS'], cup('CUP'), lid]],
    ['ESP-LAT', 'Latte', 'لاتيه', 'espresso', 75, ['milk', 'temperature', 'shot', 'syrup'], true, [['BEANS-ESP', 18, 'g', true, 'ALWAYS'], ['MILK', 180, 'ml', true, 'ALWAYS'], cup('CUP'), lid]],
    ['ESP-SPAN', 'Spanish Latte', 'سبانش لاتيه', 'espresso', 85, ['milk', 'temperature', 'shot', 'syrup'], true, [['BEANS-ESP', 18, 'g', true, 'ALWAYS'], ['MILK', 180, 'ml', true, 'ALWAYS'], ['CONDENSED', 25, 'ml', true, 'ALWAYS'], cup('CUP'), lid]],
    ['ESP-FLAT', 'Flat White', 'فلات وايت', 'espresso', 75, ['milk', 'shot'], true, [['BEANS-ESP', 18, 'g', true, 'ALWAYS'], ['MILK', 140, 'ml', true, 'ALWAYS'], cup('CUP'), lid]],
    ['BRW-V60', 'V60', 'في 60', 'manual-brew', 90, ['beans'], false, [['BEANS-FILTER', 20, 'g', true, 'ALWAYS'], cup('CUP'), lid]],
    ['BRW-CHEM', 'Chemex', 'كيمكس', 'manual-brew', 110, ['beans'], false, [['BEANS-FILTER', 32, 'g', false, 'ALWAYS'], cup('CUP')]],
    ['CLD-LAT', 'Iced Latte', 'آيس لاتيه', 'cold-coffee', 80, ['milk', 'shot', 'syrup'], true, [['BEANS-ESP', 18, 'g', true, 'ALWAYS'], ['MILK', 160, 'ml', true, 'ALWAYS'], cup('CUP'), lid]],
    ['CLD-BREW', 'Cold Brew', 'كولد برو', 'cold-coffee', 90, ['milk'], false, [['BEANS-FILTER', 22, 'g', false, 'ALWAYS'], cup('CUP'), lid]],
    ['NC-CHOC', 'Hot Chocolate', 'هوت شوكلت', 'non-coffee', 65, ['milk'], true, [['COCOA', 20, 'g', true, 'ALWAYS'], ['MILK', 180, 'ml', true, 'ALWAYS'], cup('CUP'), lid]],
    ['NC-OJ', 'Orange Juice', 'عصير برتقال', 'non-coffee', 55, [], false, [['JUICE', 250, 'ml', false, 'ALWAYS'], cup('CUP')]],
    ['TEA-MAT', 'Matcha Latte', 'ماتشا لاتيه', 'tea-matcha', 90, ['milk', 'temperature'], true, [['MATCHA', 4, 'g', true, 'ALWAYS'], ['MILK', 180, 'ml', true, 'ALWAYS'], cup('CUP'), lid]],
    ['TEA-MOR', 'Moroccan Tea', 'شاي مغربي', 'tea-matcha', 35, [], false, [['TEA', 3, 'g', false, 'ALWAYS'], cup('CUP')]],
    ['FOOD-CRO', 'Croissant', 'كرواسون', 'food', 55, [], false, [['CROISSANT', 1, 'unit', false, 'ALWAYS']]],
    ['FOOD-BAN', 'Banana Bread', 'خبز الموز', 'food', 50, [], false, [['BANANA', 1, 'unit', false, 'ALWAYS']]],
    ['RET-HOUSE', 'House Espresso 250g', 'إسبريسو البيت ٢٥٠ جم', 'retail-beans', 340, [], false, [['BAG-HOUSE', 1, 'unit', false, 'ALWAYS']]],
    ['RET-ETH', 'Ethiopia 250g', 'إثيوبيا ٢٥٠ جم', 'retail-beans', 420, [], false, [['BAG-ETH', 1, 'unit', false, 'ALWAYS']]],
    ['MER-CUP', 'Ceramic Cup', 'كوب سيراميك', 'merchandise', 280, [], false, [['CERAMIC', 1, 'unit', false, 'ALWAYS']]],
  ]

  const sellable = []
  for (const productDef of products) {
    const [sku, name, nameAr, category, price, groupKeys, sized, recipe, espresso] = productDef
    const sizes = espresso ? [
      { key: 'single', name: 'Single', nameAr: 'سنجل', priceDelta: -15, factor: 0.5, isDefault: false },
      { key: 'double', name: 'Double', nameAr: 'دبل', priceDelta: 0, factor: 1, isDefault: true },
    ] : sized ? drinkSizes : []
    const product = await prisma.product.create({
      data: {
        sku,
        name,
        nameAr,
        description: `${name} made for the Amara menu.`,
        descriptionAr: `${nameAr} من قائمة أمارا.`,
        categoryId: categories[category].id,
        price,
        active: true,
        tracksRecipe: true,
        imageUrl: PRODUCT_PHOTOS[sku] || null,
        sizes: { create: sizes },
        modifierGroups: { create: groupKeys.map((key) => ({ groupId: groups[key].id })) },
        branches: { create: branches.map((branch) => ({ branchId: branch.id, available: true })) },
      },
      include: { sizes: true, modifierGroups: { include: { group: { include: { options: true } } } } },
    })
    await prisma.recipe.create({
      data: {
        productId: product.id,
        name,
        revisions: {
          create: {
            version: 1,
            isCurrent: true,
            notes: 'Opening recipe',
            items: {
              create: recipe.map(([ingredientSku, quantity, unit, scales, appliesTo]) => ({
                ingredientId: ingredients[ingredientSku].id,
                quantity,
                unit,
                scales,
                appliesTo,
              })),
            },
          },
        },
      },
    })
    sellable.push(product)
  }

  const ethiopia = await prisma.greenCoffee.create({
    data: {
      lotNumber: 'ETH-2026-014',
      originCountry: 'Ethiopia',
      farm: 'Worka Sakaro',
      process: 'Washed',
      variety: 'Heirloom',
      altitude: '1,950–2,150 masl',
      supplierId: origin.id,
      weightKg: 42,
      costPerKg: 310,
    },
  })
  const brazil = await prisma.greenCoffee.create({
    data: {
      lotNumber: 'BRA-2026-008',
      originCountry: 'Brazil',
      farm: 'Fazenda Santa Alina',
      process: 'Natural',
      variety: 'Yellow Catuai',
      altitude: '1,150 masl',
      supplierId: origin.id,
      weightKg: 60,
      costPerKg: 220,
    },
  })
  await prisma.roastBatch.create({
    data: {
      code: 'R-2601',
      greenCoffeeId: ethiopia.id,
      greenWeightKg: 8,
      roastedWeightKg: 6.7,
      roastDate: new Date(Date.now() - 2 * 86400000),
      profile: 'Light, floral finish',
      operatorName: 'Hala Magdy',
      qualityNotes: 'Clean cup, jasmine and citrus.',
      branchId: zamalek.id,
    },
  })
  await prisma.roastBatch.create({
    data: {
      code: 'R-2590',
      greenCoffeeId: brazil.id,
      greenWeightKg: 10,
      roastedWeightKg: 8.4,
      roastDate: new Date(Date.now() - 12 * 86400000),
      profile: 'Espresso, medium',
      operatorName: 'Hala Magdy',
      qualityNotes: 'Chocolate and hazelnut. Good for milk drinks.',
      branchId: zamalek.id,
    },
  })
  const stale = await prisma.roastBatch.create({
    data: {
      code: 'R-2402',
      greenCoffeeId: brazil.id,
      greenWeightKg: 6,
      roastedWeightKg: 5,
      roastDate: new Date(Date.now() - 80 * 86400000),
      profile: 'Old sample roast',
      operatorName: 'Hala Magdy',
      qualityNotes: 'Past the freshness window. Do not sell.',
      branchId: newCairo.id,
      restricted: true,
    },
  })
  await prisma.product.create({
    data: {
      sku: 'RET-OLD',
      name: 'Archived sample bag',
      nameAr: 'كيس عينة مؤرشف',
      description: 'Blocked because the roast is outside the freshness rule.',
      descriptionAr: 'موقوف لأن التحميص خارج مدة الطزاجة.',
      categoryId: categories['retail-beans'].id,
      price: 300,
      active: true,
      tracksRecipe: true,
      roastBatchId: stale.id,
      branches: { create: branches.map((branch) => ({ branchId: branch.id, available: true })) },
      recipe: { create: { name: 'Archived bag', revisions: { create: { version: 1, isCurrent: true, items: { create: { ingredientId: ingredients['BAG-HOUSE'].id, quantity: 1, unit: 'unit', scales: false } } } } } },
    },
  })

  const today = zonedParts(new Date())
  const rand = mulberry32(20261015)
  const payments = ['CASH', 'CASH', 'CARD', 'CARD', 'INSTAPAY', 'OTHER']
  for (let index = 0; index < 140; index += 1) {
    const branch = branches[index % 2]
    const cashier = branch.id === zamalek.id ? omar : layla
    const day = addDays(today, -Math.floor(index / 10))
    const hour = 8 + Math.floor(rand() * 13)
    const soldAt = zonedTimeToUtc(day.year, day.month, day.day, hour, Math.floor(rand() * 50))
    const chosen = [sellable[Math.floor(rand() * sellable.length)], sellable[Math.floor(rand() * sellable.length)]]
    const items = chosen.map((product) => {
      const required = product.modifierGroups.filter((link) => link.group.required).map((link) => link.group.options[0].id)
      const size = product.sizes.find((row) => row.isDefault)
      return { productId: product.id, quantity: rand() > 0.8 ? 2 : 1, sizeKey: size?.key, modifierOptionIds: required }
    })
    const method = payments[Math.floor(rand() * payments.length)]
    await checkoutOrder({
      user: { id: cashier.id, name: cashier.name, roleKey: 'CASHIER', permissions: new Set(['pos.checkout', 'pos.discount']), branchIds: [branch.id] },
      idempotencyKey: `seed-order-${String(index).padStart(4, '0')}`,
      soldAt,
      body: {
        branchId: branch.id,
        orderType: rand() > 0.45 ? 'TAKEAWAY' : 'DINE_IN',
        discount: 0,
        items,
        payment: { method, tendered: method === 'CASH' ? 5000 : undefined, reference: method === 'INSTAPAY' ? `IP${100000 + index}` : null },
      },
    })
  }

  const latte = sellable.find((product) => product.sku === 'ESP-LAT')
  const milkOption = latte.modifierGroups.find((link) => link.group.key === 'milk').group.options[0]
  await logWaste({
    user: { id: nour.id, name: nour.name },
    body: { branchId: zamalek.id, productId: latte.id, quantity: 1, reason: 'Milk was spilled during service', sizeKey: 'M', modifierOptionIds: [milkOption.id] },
  })

  const { applyStockChange } = await import('../server/services/inventory.js')
  async function setLevel(branchId, sku, target) {
    const balance = await prisma.stockBalance.findUnique({ where: { ingredientId_branchId: { ingredientId: ingredients[sku].id, branchId } } })
    const delta = Math.round((target - Number(balance.quantity)) * 1000) / 1000
    if (!delta) return
    await prisma.$transaction((tx) => applyStockChange(tx, {
      branchId,
      ingredientId: ingredients[sku].id,
      quantityInStockUnit: delta,
      type: 'ADJUST',
      reason: 'Set a demonstration low-stock level',
      referenceType: 'SEED',
      referenceId: sku,
      userId: amira.id,
    }))
  }
  await setLevel(zamalek.id, 'MATCHA', 0.15)
  await setLevel(newCairo.id, 'OAT', 1.2)

  const monthStart = zonedTimeToUtc(today.year, today.month, 1)
  const monthEnd = zonedTimeToUtc(today.month === 12 ? today.year + 1 : today.year, today.month === 12 ? 1 : today.month + 1, 1)
  const dayStart = zonedTimeToUtc(today.year, today.month, today.day)
  const dayEnd = zonedTimeToUtc(today.year, today.month, today.day + 1)
  for (const branch of branches) {
    await prisma.salesTarget.create({ data: { branchId: branch.id, scope: 'BRANCH', period: 'MONTHLY', amount: branch.id === zamalek.id ? 180000 : 150000, startDate: monthStart, endDate: monthEnd } })
    await prisma.salesTarget.create({ data: { branchId: branch.id, scope: 'BRANCH', period: 'DAILY', amount: branch.id === zamalek.id ? 8500 : 7000, startDate: dayStart, endDate: dayEnd } })
    await prisma.expense.create({ data: { branchId: branch.id, category: 'Rent', amount: branch.id === zamalek.id ? 45000 : 38000, incurredOn: monthStart, description: 'Monthly shop rent', paymentMethod: 'BANK', createdById: amira.id } })
    await prisma.expense.create({ data: { branchId: branch.id, category: 'Utilities', amount: 4200, incurredOn: new Date(), description: 'Electricity and water', paymentMethod: 'CASH', createdById: karim.id } })
  }
  await prisma.salesTarget.create({
    data: { branchId: zamalek.id, scope: 'EMPLOYEE', period: 'MONTHLY', amount: 40000, employeeId: employees[omar.email].id, startDate: monthStart, endDate: monthEnd, bonusTiers: [{ thresholdPercent: 100, bonusAmount: 500 }, { thresholdPercent: 120, bonusAmount: 900 }] },
  })
  await prisma.salesTarget.create({ data: { branchId: zamalek.id, scope: 'RETAIL', period: 'MONTHLY', amount: 80, startDate: monthStart, endDate: monthEnd, notes: 'Retail coffee bags' } })

  const now = new Date()
  await prisma.shift.create({ data: { employeeId: employees[omar.email].id, branchId: zamalek.id, startsAt: new Date(now.getTime() - 4 * 36e5), endsAt: new Date(now.getTime() + 4 * 36e5), roleLabel: 'Cashier', status: 'IN_PROGRESS' } })
  const nourShift = await prisma.shift.create({ data: { employeeId: employees[nour.email].id, branchId: zamalek.id, startsAt: new Date(now.getTime() - 30 * 60000), endsAt: new Date(now.getTime() + 7 * 36e5), roleLabel: 'Bar', status: 'SCHEDULED' } })
  await prisma.shift.create({ data: { employeeId: employees[layla.email].id, branchId: newCairo.id, startsAt: new Date(now.getTime() - 3 * 36e5), endsAt: new Date(now.getTime() + 5 * 36e5), roleLabel: 'Cashier', status: 'IN_PROGRESS' } })
  await prisma.attendance.create({ data: { employeeId: employees[omar.email].id, branchId: zamalek.id, clockIn: new Date(now.getTime() - 4 * 36e5) } })
  await prisma.attendance.create({ data: { employeeId: employees[layla.email].id, branchId: newCairo.id, clockIn: new Date(now.getTime() - 3 * 36e5) } })
  void nourShift

  await prisma.purchaseOrder.create({
    data: {
      number: 'PO-0001',
      supplierId: dairy.id,
      branchId: newCairo.id,
      status: 'DRAFT',
      notes: 'Suggested by the low oat milk count. Not sent.',
      createdById: hala.id,
      items: { create: [{ ingredientId: ingredients.OAT.id, quantity: 12, unitCost: 90 }] },
    },
  })
  await prisma.purchaseOrder.create({
    data: {
      number: 'PO-0002',
      supplierId: origin.id,
      branchId: zamalek.id,
      status: 'RECEIVED',
      createdById: hala.id,
      approvedById: amira.id,
      approvedAt: new Date(Date.now() - 6 * 86400000),
      items: { create: [{ ingredientId: ingredients['BEANS-ESP'].id, quantity: 5, unitCost: 900, receivedQty: 5 }] },
      receipts: { create: [{ receivedById: hala.id, notes: 'Beans checked and stored.', lines: [{ receivedQty: 5 }] }] },
    },
  })

  await prisma.equipment.create({ data: { assetCode: 'ESP-ZM-01', name: 'Victoria Arduino Eagle One', nameAr: 'ماكينة الإسبريسو', type: 'Espresso machine', branchId: zamalek.id, photoUrl: PHOTO.espressoMachine, purchaseDate: new Date('2024-01-15'), warrantyUntil: new Date('2027-01-15'), nextMaintenance: new Date(Date.now() - 86400000), serviceProvider: 'Cairo Espresso Service', status: 'OPERATIONAL' } })
  await prisma.equipment.create({ data: { assetCode: 'GRN-ZM-01', name: 'Mahlkönig E65S', nameAr: 'مطحنة الإسبريسو', type: 'Grinder', branchId: zamalek.id, photoUrl: PHOTO.grinder, nextMaintenance: new Date(Date.now() + 5 * 86400000), serviceProvider: 'Cairo Espresso Service', status: 'OPERATIONAL', usageCount: 18420, usageUnit: 'shots' } })
  await prisma.equipment.create({ data: { assetCode: 'WAT-NC-01', name: 'Water filter bank', nameAr: 'فلاتر المياه', type: 'Water filtration', branchId: newCairo.id, photoUrl: PHOTO.filter, nextMaintenance: new Date(Date.now() + 12 * 86400000), serviceProvider: 'Pure Water Egypt', status: 'OPERATIONAL' } })
  await prisma.equipment.create({ data: { assetCode: 'FRD-ZM-01', name: 'Display fridge', nameAr: 'ثلاجة العرض', type: 'Refrigerator', branchId: zamalek.id, photoUrl: PHOTO.fridge, nextMaintenance: new Date(Date.now() + 20 * 86400000), status: 'OPERATIONAL' } })

  await prisma.customer.createMany({
    data: [
      { name: 'Sara Mostafa', phone: '0100 555 1001', loyaltyPoints: 120 },
      { name: 'Hassan Farid', phone: '0100 555 1002', loyaltyPoints: 40 },
      { name: 'Lina George', phone: '0100 555 1003', loyaltyPoints: 15 },
    ],
  })
  await prisma.auditLog.create({ data: { userId: amira.id, action: 'SEED', entity: 'BusinessSettings', entityId: 'default', metadata: { note: 'Demonstration data loaded' } } })
  console.log('Demonstration data is ready.')
}

main()
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
