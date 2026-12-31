import { readPlatform } from "../../lib/platform.js";
import { prisma } from "../../lib/prisma.js";

/** Which of these customers may not send right now, because they or a Super Admin stopped it */
export async function findQuiet(businessIds: string[]) {
  if (businessIds.length === 0) return () => false;
  const [{ stoppedAt }, stopped] = await Promise.all([
    readPlatform(),
    prisma.business.findMany({
      where: { id: { in: businessIds }, OR: [{ stoppedAt: { not: null } }, { suspendedAt: { not: null } }, { heldAt: { not: null } }] },
      select: { id: true },
    }),
  ]);
  const quiet = new Set(stopped.map(({ id }) => id));
  return (businessId: string) => stoppedAt !== null || quiet.has(businessId);
}
