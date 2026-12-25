export abstract class InviteTokenValidationRepo {
  abstract findTokenUnscoped(token: string): Promise<{
    companyId: string;
    company: { name: string | null };
    createdBy: { email: string; firstName: string; lastName: string };
    expiresAt: Date;
  } | null>;
}
