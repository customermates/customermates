import { describe, expect, it } from "vitest";

import { connectFailure } from "../connect-failure";

const titleOf = (search: string) => connectFailure(new URLSearchParams(search))?.titleKey;

describe("connectFailure", () => {
  it("finds no failure in a return without an error", () => {
    expect(connectFailure(new URLSearchParams("account_id=acc_1&status=CREATION_SUCCESS"))).toBeNull();
    expect(connectFailure(new URLSearchParams("channelConnected=google"))).toBeNull();
  });

  it.each([
    ["errors/already_exists", "alreadyExists"],
    ["errors/invalid_credentials", "invalidCredentials"],
    ["errors/expired_credentials", "invalidCredentials"],
    ["errors/missing_credentials", "invalidCredentials"],
    ["errors/expired_link", "expiredLink"],
    ["errors/checkpoint_error", "checkpoint"],
    ["errors/invalid_checkpoint_solution", "checkpoint"],
    ["errors/disconnected_account", "disconnected"],
  ])("names the reason behind %s", (type, reason) => {
    expect(titleOf(`error_type=${type}`)).toBe(`ConnectedAccountsCard.${reason}ToastTitle`);
  });

  it("reads the reason from the title when the type says nothing", () => {
    expect(titleOf("error_title=Account+already+exists")).toBe("ConnectedAccountsCard.alreadyExistsToastTitle");
    expect(titleOf("error_type=errors/unknown&error_title=Link+expired")).toBe(
      "ConnectedAccountsCard.expiredLinkToastTitle",
    );
    expect(titleOf("error_title=Wrong+password")).toBe("ConnectedAccountsCard.invalidCredentialsToastTitle");
  });

  it("still says that the connection failed when the reason is unknown", () => {
    expect(titleOf("error_type=errors/unexpected")).toBe("ConnectedAccountsCard.failedToastTitle");
  });
});
