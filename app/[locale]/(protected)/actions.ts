"use server";

import type { GetQueryParams } from "@/core/base/base-get.schema";

import {
  getGetCalendarsInteractor,
  getGetCalendarByIdInteractor,
  getGetMessagingFilterOptionsInteractor,
  getGetMyConnectedAccountsInteractor,
} from "@/core/di";
import { serializeTypedResult } from "@/core/utils/action-result";
import { resolveOptions } from "@/core/utils/resolve-options";

export async function getConnectedAccountsAction() {
  return serializeTypedResult(getGetMyConnectedAccountsInteractor().invoke());
}

export async function getMessagingFilterOptionsAction() {
  return serializeTypedResult(getGetMessagingFilterOptionsInteractor().invoke());
}

export async function getCalendarsAction(params?: GetQueryParams) {
  return serializeTypedResult(getGetCalendarsInteractor().invoke(params));
}

export async function resolveCalendarOptionsAction(ids: string[]) {
  return resolveOptions(
    ids,
    (id) => getGetCalendarByIdInteractor().invoke({ id }),
    ({ id, name, provider }) => ({ id, name, provider }),
  );
}
