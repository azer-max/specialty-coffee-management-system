import prisma from '../lib/prisma.js'

export async function audit({ userId, action, entity, entityId, branchId, metadata }) {
  await prisma.auditLog.create({
    data: {
      userId: userId || null,
      action,
      entity,
      entityId: entityId || null,
      branchId: branchId || null,
      metadata: metadata || undefined,
    },
  })
}
