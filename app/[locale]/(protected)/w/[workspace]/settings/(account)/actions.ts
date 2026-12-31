"use server";

import type { UpdateUserDetailsData } from "@/features/user/upsert/update-user-details.interactor";
import type { CreateApiKeyData } from "@/features/api-key/create-api-key.interactor";
import type { DeleteApiKeyData } from "@/features/api-key/delete-api-key.interactor";

import type { DisconnectConnectedAppData } from "@/features/connected-apps/connected-app.schema";
import type {
  SetNotificationPauseData,
  SetNotificationPreferencesData,
} from "@/features/notifications/notification.schema";
import type {
  FinishPasskeyConfirmationData,
  FinishPasskeyRegistrationData,
  RemovePasskeyData,
  StartPasskeyRegistrationData,
} from "@/features/passkey/passkey.schema";

import {
  getUpdateUserDetailsInteractor,
  getCreateApiKeyInteractor,
  getDeleteApiKeyInteractor,
  getDisconnectConnectedAppInteractor,
  getGetApiKeysInteractor,
  getGetConnectedAppsInteractor,
  getSetNotificationPauseInteractor,
  getSetNotificationPreferencesInteractor,
  getStartPasskeyRegistrationInteractor,
  getFinishPasskeyRegistrationInteractor,
  getRemovePasskeyInteractor,
  getStartPasskeyConfirmationInteractor,
  getFinishPasskeyConfirmationInteractor,
  getSignOutInteractor,
} from "@/core/di";
import { settingsHref } from "@/core/navigation/settings-routes";
import { serializeResult, serializeTypedResult } from "@/core/utils/action-result";
import { appRedirectHref } from "@/features/auth/next/app-redirect";

export async function updateUserAction(data: UpdateUserDetailsData) {
  return serializeResult(getUpdateUserDetailsInteractor().invoke(data));
}

export async function createApiKeyAction(data: CreateApiKeyData) {
  return serializeResult(getCreateApiKeyInteractor().invoke(data));
}

export async function deleteApiKeyAction(data: DeleteApiKeyData) {
  return serializeResult(getDeleteApiKeyInteractor().invoke(data));
}

export async function refreshApiKeysAction() {
  return serializeTypedResult(getGetApiKeysInteractor().invoke());
}

export async function disconnectConnectedAppAction(data: DisconnectConnectedAppData) {
  return serializeResult(getDisconnectConnectedAppInteractor().invoke(data));
}

export async function refreshConnectedAppsAction() {
  return serializeTypedResult(getGetConnectedAppsInteractor().invoke());
}

export async function setNotificationPreferencesAction(data: SetNotificationPreferencesData) {
  return serializeResult(getSetNotificationPreferencesInteractor().invoke(data));
}

export async function setNotificationPauseAction(data: SetNotificationPauseData) {
  return serializeResult(getSetNotificationPauseInteractor().invoke(data));
}

export async function startPasskeyRegistrationAction(data: StartPasskeyRegistrationData) {
  return serializeResult(getStartPasskeyRegistrationInteractor().invoke(data));
}

export async function finishPasskeyRegistrationAction(data: FinishPasskeyRegistrationData) {
  return serializeResult(getFinishPasskeyRegistrationInteractor().invoke(data));
}

export async function removePasskeyAction(data: RemovePasskeyData) {
  return serializeResult(getRemovePasskeyInteractor().invoke(data));
}

export async function startPasskeyConfirmationAction() {
  return serializeResult(getStartPasskeyConfirmationInteractor().invoke());
}

export async function finishPasskeyConfirmationAction(data: FinishPasskeyConfirmationData) {
  return serializeResult(getFinishPasskeyConfirmationInteractor().invoke(data));
}

export async function signInAgainForPasskeysAction() {
  const wayBack = await appRedirectHref(settingsHref("profile"));
  return serializeResult(getSignOutInteractor().invoke({ wayBack }));
}
