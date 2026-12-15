import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";

import { reaction, toJS } from "mobx";

import { GET_PARAM_KEYS, decodeGetParams, encodeGetParams } from "@/core/utils/get-params";
import { ALL_VIEW_KEY } from "@/core/data-view/data-view-keys";
import { DEFAULT_DATA_VIEW_PAGE_SIZE } from "@/core/data-view/data-view-state.schema";
import { SHARED_VIEW_PARAM, decodeSharedView } from "@/core/data-view/shared-view-link";

const OWNED_KEYS = new Set<string>(GET_PARAM_KEYS);

type DataViewUrlSyncWindow = Pick<
  Window,
  "addEventListener" | "clearTimeout" | "history" | "location" | "removeEventListener" | "setTimeout"
>;

function withForeignParams(currentSearch: string, owned: URLSearchParams): string {
  const merged = new URLSearchParams();

  for (const [key, value] of new URLSearchParams(currentSearch)) if (!OWNED_KEYS.has(key)) merged.append(key, value);
  for (const [key, value] of owned) merged.append(key, value);

  return merged.toString();
}

function getQueryString<E extends HasId>(store: BaseDataViewStore<E>, currentSearch: string): string {
  return withForeignParams(
    currentSearch,
    encodeGetParams({
      filters: store.filters,
      searchTerm: store.searchTerm,
      sortDescriptor: store.sortableColumnIds.size > 0 ? store.sortDescriptor : undefined,
      page: store.pagination?.page,
      pageSize: store.pagination?.pageSize,
      viewId: store.activeViewKey === ALL_VIEW_KEY ? undefined : store.activeViewKey,
      viewMode: store.viewMode,
      grouping: toJS(store.grouping) ?? undefined,
    }),
  );
}

function needsUrlUpdate<E extends HasId>(store: BaseDataViewStore<E>, currentSearch: string): boolean {
  const raw = currentSearch.startsWith("?") ? currentSearch.slice(1) : currentSearch;
  let normalizedSearch = raw;
  try {
    normalizedSearch = withForeignParams(raw, encodeGetParams(decodeGetParams(new URLSearchParams(raw))));
  } catch {
    normalizedSearch = raw;
  }
  return normalizedSearch !== getQueryString(store, raw);
}

function openSharedView<E extends HasId>(store: BaseDataViewStore<E>, browser: DataViewUrlSyncWindow): void {
  const params = new URLSearchParams(browser.location.search);
  const token = params.get(SHARED_VIEW_PARAM);
  if (token === null) return;

  params.delete(SHARED_VIEW_PARAM);
  const shared = decodeSharedView(token);
  const ownsView = store.views.some((view) => view.id === params.get("view"));
  if (shared && !ownsView && store.applySharedView(shared)) params.delete("view");
  const query = params.toString();
  browser.history.replaceState(null, "", query ? `${browser.location.pathname}?${query}` : browser.location.pathname);
}

export function connectDataViewUrlSync<E extends HasId>(
  store: BaseDataViewStore<E>,
  browser: DataViewUrlSyncWindow = window,
): () => void {
  const boundPathname = browser.location.pathname;
  let updateTimer: number | undefined;
  let isRestoringFromHistory = false;
  let isNavigatingAway = false;

  const clearPendingUpdate = () => {
    if (updateTimer === undefined) return;
    browser.clearTimeout(updateTimer);
    updateTimer = undefined;
  };

  const syncUrlToState = () => {
    updateTimer = undefined;
    if (isRestoringFromHistory) {
      isRestoringFromHistory = false;
      return;
    }
    if (isNavigatingAway || browser.location.pathname !== boundPathname) return;

    const currentSearch = browser.location.search.slice(1);
    if (!needsUrlUpdate(store, currentSearch)) return;

    const queryString = getQueryString(store, currentSearch);
    browser.history.replaceState(null, "", queryString ? `${boundPathname}?${queryString}` : boundPathname);
  };

  const pauseForNavigation = (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download")) return;
    if (anchor.target && anchor.target !== "_self") return;
    const destination = new URL(anchor.href, browser.location.href);
    if (destination.origin !== browser.location.origin || destination.pathname === boundPathname) return;
    isNavigatingAway = true;
    clearPendingUpdate();
  };

  const restoreFromHistory = () => {
    if (browser.location.pathname !== boundPathname) return;
    isNavigatingAway = false;

    const restored = new URLSearchParams(browser.location.search).get("view") ?? ALL_VIEW_KEY;
    if (restored === store.activeViewKey) return;

    isRestoringFromHistory = true;
    try {
      store.applyView(restored);
    } finally {
      if (updateTimer === undefined) isRestoringFromHistory = false;
    }
  };

  const disposeReaction = reaction(
    () => ({
      activeViewKey: store.activeViewKey,
      filters: toJS(store.filters),
      groupingKey: store.groupingKey,
      isRefreshing: store.isRefreshing,
      page: store.pagination?.page ?? 1,
      pageSize: store.pagination?.pageSize ?? DEFAULT_DATA_VIEW_PAGE_SIZE,
      searchTerm: store.searchTerm,
      sortDescriptor: toJS(store.sortDescriptor),
      viewMode: store.viewMode,
    }),
    () => {
      if (isNavigatingAway || store.isRefreshing) return;
      clearPendingUpdate();
      updateTimer = browser.setTimeout(syncUrlToState, 100);
    },
  );

  openSharedView(store, browser);
  browser.addEventListener("click", pauseForNavigation);
  browser.addEventListener("popstate", restoreFromHistory);

  if ((store.filters?.length ?? 0) > 0 || Boolean(store.searchTerm) || store.activeViewKey !== ALL_VIEW_KEY)
    syncUrlToState();

  return () => {
    browser.removeEventListener("click", pauseForNavigation);
    browser.removeEventListener("popstate", restoreFromHistory);
    disposeReaction();
    clearPendingUpdate();
  };
}
