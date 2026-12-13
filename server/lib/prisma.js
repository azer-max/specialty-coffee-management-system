import '../load-env.js'
import { Prisma, PrismaClient } from '@prisma/client'

if (!Prisma.Decimal.prototype.toJSON) {
  Object.defineProperty(Prisma.Decimal.prototype, 'toJSON', {
    value() {
      return this.toNumber()
    },
  })
}

const prisma = new PrismaClient()

export { Prisma }
export default prisma
