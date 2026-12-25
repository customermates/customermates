const ALREADY_EXISTS = {
  titleKey: "ConnectedAccountsCard.alreadyExistsToastTitle",
  descriptionKey: "ConnectedAccountsCard.alreadyExistsToastDescription",
} as const;
const INVALID_CREDENTIALS = {
  titleKey: "ConnectedAccountsCard.invalidCredentialsToastTitle",
  descriptionKey: "ConnectedAccountsCard.invalidCredentialsToastDescription",
} as const;
const EXPIRED_LINK = {
  titleKey: "ConnectedAccountsCard.expiredLinkToastTitle",
  descriptionKey: "ConnectedAccountsCard.expiredLinkToastDescription",
} as const;
const CHECKPOINT = {
  titleKey: "ConnectedAccountsCard.checkpointToastTitle",
  descriptionKey: "ConnectedAccountsCard.checkpointToastDescription",
} as const;
const DISCONNECTED = {
  titleKey: "ConnectedAccountsCard.disconnectedToastTitle",
  descriptionKey: "ConnectedAccountsCard.disconnectedToastDescription",
} as const;
export const CONNECT_FAILED = {
  titleKey: "ConnectedAccountsCard.failedToastTitle",
  descriptionKey: "ConnectedAccountsCard.failedToastDescription",
} as const;

function failureKeys(errorType: string | null, errorTitle: string | null) {
  switch (errorType?.split("/").pop()) {
    case "already_exists":
      return ALREADY_EXISTS;
    case "invalid_credentials":
    case "expired_credentials":
    case "missing_credentials":
      return INVALID_CREDENTIALS;
    case "expired_link":
      return EXPIRED_LINK;
    case "checkpoint_error":
    case "invalid_checkpoint_solution":
      return CHECKPOINT;
    case "disconnected_account":
      return DISCONNECTED;
  }

  const title = errorTitle?.toLowerCase() ?? "";
  if (title.includes("already exist")) return ALREADY_EXISTS;
  if (title.includes("expired")) return EXPIRED_LINK;
  if (title.includes("credential") || title.includes("password")) return INVALID_CREDENTIALS;

  return CONNECT_FAILED;
}

export function connectFailure(returned: Pick<URLSearchParams, "get">) {
  const errorType = returned.get("error_type");
  const errorTitle = returned.get("error_title");
  return errorType === null && errorTitle === null ? null : failureKeys(errorType, errorTitle);
}
