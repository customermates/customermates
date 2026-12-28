import { useMemo } from "react";

import type { IntlStore } from "./intl.store";
import { useClientReady } from "@/core/utils/use-client-ready";
import { useRootStore } from "./root-store.provider";

const FIGURE_SPACE = "\u2007";
const keepsPlace = (characters: number) => () => FIGURE_SPACE.repeat(characters);

const placesOf = (dateTime: boolean) =>
  ({
    numericalLong: keepsPlace(dateTime ? 20 : 10),
    numericalShort: keepsPlace(dateTime ? 18 : 8),
    descriptiveShort: keepsPlace(dateTime ? 20 : 11),
    descriptiveLong: keepsPlace(dateTime ? 26 : 16),
    relative: keepsPlace(10),
  }) satisfies IntlStore["dateFormatMap"];

const DATE_PLACES = placesOf(false);
const DATE_TIME_PLACES = placesOf(true);

const ZONED_FORMATTERS = new Map<keyof IntlStore, () => string>([
  ["formatNumericalLongDate", DATE_PLACES.numericalLong],
  ["formatNumericalShortDate", DATE_PLACES.numericalShort],
  ["formatDescriptiveShortDate", DATE_PLACES.descriptiveShort],
  ["formatDescriptiveLongDate", DATE_PLACES.descriptiveLong],
  ["formatNumericalLongDateTime", DATE_TIME_PLACES.numericalLong],
  ["formatNumericalShortDateTime", DATE_TIME_PLACES.numericalShort],
  ["formatDescriptiveShortDateTime", DATE_TIME_PLACES.descriptiveShort],
  ["formatDescriptiveLongDateTime", DATE_TIME_PLACES.descriptiveLong],
  ["formatTime", keepsPlace(7)],
  ["formatRelativeTime", DATE_PLACES.relative],
  ["formatMonthYear", keepsPlace(12)],
  ["formatDayMonth", keepsPlace(5)],
  ["formatDateRange", keepsPlace(18)],
  ["formatDateTimeRange", keepsPlace(28)],
]);

declare const hydrationSafeIntlStore: unique symbol;

export type HydrationSafeIntlStore = IntlStore & {
  readonly [hydrationSafeIntlStore]: true;
};

function beforeHydration(store: IntlStore): HydrationSafeIntlStore {
  return new Proxy(store, {
    get(target, property) {
      if (property === "rendersZonedValues") return false;
      if (property === "dateFormatMap") return DATE_PLACES;
      if (property === "dateTimeFormatMap") return DATE_TIME_PLACES;
      const place = ZONED_FORMATTERS.get(property as keyof IntlStore);
      if (place) return place;

      const value = Reflect.get(target, property, target) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as HydrationSafeIntlStore;
}

export function useHydratedIntlStore(): HydrationSafeIntlStore {
  const { intlStore } = useRootStore();
  const clientReady = useClientReady();
  const serverView = useMemo(() => beforeHydration(intlStore), [intlStore]);

  return (clientReady ? intlStore : serverView) as HydrationSafeIntlStore;
}
