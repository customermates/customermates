import type { Data, Validated } from "@/core/validation/validation.utils";
import type { InviteTokenValidationRepo } from "./invite-token-validation.repo";

import { z } from "zod";

import { Validate } from "@/core/decorators/validate.decorator";
import { ValidateOutput } from "@/core/decorators/validate-output.decorator";
import { SystemInteractor } from "@/core/decorators/system-interactor.decorator";
import { memberNameOrEmail } from "@/core/utils/member-name";

const OutputSchema = z.discriminatedUnion("valid", [
  z.object({
    valid: z.literal(true),
    companyId: z.string(),
    companyName: z.string().nullable(),
    expiresAt: z.date(),
    inviterName: z.string().min(1),
  }),
  z.object({
    valid: z.literal(false),
    errorMessage: z.enum(["invalidInviteLink", "inviteLinkExpired"]),
  }),
]);

const Schema = z.object({
  token: z
    .string()
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
});
type InviteTokenData = Data<typeof Schema>;

type ValidatedInviteToken = z.infer<typeof OutputSchema>;

@SystemInteractor
export class InviteTokenValidationInteractor {
  constructor(private repo: InviteTokenValidationRepo) {}

  @Validate(Schema)
  @ValidateOutput(OutputSchema)
  async invoke(data: InviteTokenData): Validated<ValidatedInviteToken> {
    if (!data.token) {
      return {
        ok: true,
        data: {
          valid: false,
          errorMessage: "invalidInviteLink",
        },
      };
    }

    const inviteToken = await this.repo.findTokenUnscoped(data.token);

    if (!inviteToken) {
      return {
        ok: true,
        data: {
          valid: false,
          errorMessage: "invalidInviteLink",
        },
      };
    }

    if (Date.now() >= inviteToken.expiresAt.getTime()) {
      return {
        ok: true,
        data: {
          valid: false,
          errorMessage: "inviteLinkExpired",
        },
      };
    }

    return {
      ok: true,
      data: {
        valid: true,
        companyId: inviteToken.companyId,
        companyName: inviteToken.company.name,
        expiresAt: inviteToken.expiresAt,
        inviterName: memberNameOrEmail(inviteToken.createdBy),
      },
    };
  }
}
