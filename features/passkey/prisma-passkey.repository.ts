import type { Passkey } from "@/generated/prisma";
import type {
  NewPasskey,
  PasskeyConfirmation,
  PasskeyPurpose,
  PasskeyRepo,
  PasskeySessionOfLogin,
  StoredPasskey,
} from "./passkey.repo";

import { TenantRepository } from "@/core/base/tenant-repository";

function storedPasskey(row: Passkey): StoredPasskey {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    credentialId: row.credentialId,
    publicKey: new Uint8Array(row.publicKey),
    counter: Number(row.counter),
    transports: row.transports,
  };
}

export class PrismaPasskeyRepo extends TenantRepository implements PasskeyRepo {
  async findPasskeysOfLogin(authUserId: string): Promise<StoredPasskey[]> {
    const rows = await this.prisma.passkey.findMany({
      where: { authUserId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return rows.map(storedPasskey);
  }

  async createPasskey(authUserId: string, passkey: NewPasskey): Promise<StoredPasskey | null> {
    const [row] = await this.prisma.passkey.createManyAndReturn({
      data: [{ ...passkey, publicKey: new Uint8Array(passkey.publicKey), authUserId }],
      skipDuplicates: true,
    });
    return row ? storedPasskey(row) : null;
  }

  async deletePasskey(authUserId: string, id: string): Promise<StoredPasskey | null> {
    const row = await this.prisma.passkey.findFirst({ where: { id, authUserId } });
    if (!row) return null;
    const { count } = await this.prisma.passkey.deleteMany({ where: { id, authUserId } });
    return count ? storedPasskey(row) : null;
  }

  async deletePasskeysOfLogin(authUserId: string): Promise<number> {
    const { count } = await this.prisma.passkey.deleteMany({ where: { authUserId } });
    return count;
  }

  async saveChallenge(sessionId: string, purpose: PasskeyPurpose, challenge: string, expiresAt: Date): Promise<void> {
    const open = { challenge, challengePurpose: purpose, challengeExpiresAt: expiresAt };
    await this.prisma.passkeySession.upsert({
      where: { sessionId },
      create: { sessionId, ...open },
      update: open,
    });
  }

  async takeChallenge(sessionId: string, purpose: PasskeyPurpose, now: Date): Promise<string | null> {
    const open = await this.prisma.passkeySession.findFirst({
      where: { sessionId, challengePurpose: purpose, challengeExpiresAt: { gt: now } },
      select: { challenge: true },
    });
    if (!open?.challenge) return null;
    const { count } = await this.prisma.passkeySession.updateMany({
      where: { sessionId, challenge: open.challenge },
      data: { challenge: null, challengePurpose: null, challengeExpiresAt: null },
    });
    return count ? open.challenge : null;
  }

  async holdSession(sessionId: string): Promise<boolean> {
    const held = await this.prisma.$queryRaw<
      unknown[]
    >`SELECT 1 FROM "PasskeySession" WHERE "sessionId" = ${sessionId} FOR UPDATE`;
    return held.length > 0;
  }

  async saveConfirmation(
    { authUserId, sessionId }: PasskeySessionOfLogin,
    confirmation: PasskeyConfirmation,
    counter: number,
  ): Promise<boolean> {
    await this.prisma.passkey.updateMany({
      where: { id: confirmation.passkeyId, authUserId, counter: { lte: counter } },
      data: { counter, lastUsedAt: confirmation.confirmedAt },
    });
    const { count } = await this.prisma.passkeySession.updateMany({ where: { sessionId }, data: confirmation });
    return count > 0;
  }

  async findConfirmation(sessionId: string, since: Date): Promise<PasskeyConfirmation | null> {
    const row = await this.prisma.passkeySession.findFirst({
      where: { sessionId, confirmedAt: { gt: since } },
      select: { confirmedAt: true, passkeyId: true },
    });
    return row?.confirmedAt && row.passkeyId ? { confirmedAt: row.confirmedAt, passkeyId: row.passkeyId } : null;
  }
}
