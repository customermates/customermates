import type { RootStore } from "@/core/stores/root.store";
import { BaseStore } from "@/core/base/base.store";
import type { SubscriptionDto } from "@/ee/subscription/get-subscription.interactor";
import type { SelectableOffer } from "./plan-picker";

import { action, makeObservable, observable } from "mobx";

import {
  abandonCheckoutAction,
  createCheckoutSessionAction,
  refreshSubscriptionAction,
  getSubscriptionAction,
  getBillingPortalUrlAction,
} from "../../actions";
import { notifyIfWorkspaceChanged } from "@/core/errors/workspace-changed-notice";
import { toastZodErrorTree } from "@/core/utils/toast-zod-error-tree";

/**
 * Shown to an admin who does not pay the subscription: "cardOnly" before the card page opens,
 * "payerOnly" instead of Lemon Squeezy's change-plan page, which only the payer can open.
 */
export type BillingNotice =
  | { kind: "cardOnly"; url: string; payer: string | null }
  | { kind: "payerOnly"; payer: string | null };

export class SubscriptionStore extends BaseStore {
  subscription: SubscriptionDto | null = null;
  billingNotice: BillingNotice | null = null;

  constructor(rootStore: RootStore) {
    super(rootStore);
    makeObservable(this, {
      subscription: observable,
      billingNotice: observable.ref,
      setBillingNotice: action,
      openCardPage: action,
      handleSubscribe: action,
      handleChangePlan: action,
      handleAbandon: action,
      handleManageBilling: action,
      handleRefresh: action,
      setSubscription: action,
    });
  }

  setSubscription = (subscription: SubscriptionDto | null) => {
    this.subscription = subscription;
  };

  setBillingNotice = (notice: BillingNotice | null) => {
    this.billingNotice = notice;
  };

  reloadSubscription = async (): Promise<void> => {
    const subscription = await getSubscriptionAction();
    if (!subscription.ok) {
      if (notifyIfWorkspaceChanged(subscription)) return;
      throw new Error("Subscription could not be loaded");
    }
    this.setSubscription(subscription.data);
  };

  handleSubscribe = async (offer: SelectableOffer): Promise<void> => {
    await this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await createCheckoutSessionAction(offer);
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return;
      }
      if (res.data.checkout !== "started") {
        await this.reloadSubscription();
        return;
      }
      window.location.assign(res.data.url);
    });
  };

  /** Opens Lemon Squeezy's change-plan page of a running subscription; the webhook brings the new plan back. */
  handleChangePlan = async (): Promise<void> => {
    await this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await getBillingPortalUrlAction({ target: "changePlan" });
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return;
      }
      if (!res.data.url) {
        this.setBillingNotice({ kind: "payerOnly", payer: res.data.payer });
        return;
      }
      window.location.assign(res.data.url);
    });
  };

  handleAbandon = async (): Promise<void> => {
    await this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await abandonCheckoutAction();
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return;
      }
      await this.reloadSubscription();
    });
  };

  handleManageBilling = async (): Promise<void> => {
    await this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await getBillingPortalUrlAction({ target: "portal" });
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return;
      }
      if (!res.data.url) return;
      if (res.data.scope === "paymentMethod") {
        this.setBillingNotice({ kind: "cardOnly", url: res.data.url, payer: res.data.payer });
        return;
      }
      window.location.assign(res.data.url);
    });
  };

  openCardPage = () => {
    const notice = this.billingNotice;
    this.setBillingNotice(null);
    if (notice?.kind === "cardOnly") window.location.assign(notice.url);
  };

  handleRefresh = async (): Promise<void> => {
    await this.rootStore.loadingOverlayStore.withLoading(async () => {
      const res = await refreshSubscriptionAction();
      if (!res.ok) {
        toastZodErrorTree(res.error);
        return;
      }

      await this.reloadSubscription();
      this.toastSuccess("Subscription.refreshSuccess");
    });
  };
}
