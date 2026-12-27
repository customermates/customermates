import { action, makeObservable, observable } from "mobx";

type RuntimeAvatarKind = "contact" | "organization" | "messaging";

export type RuntimeIdentity = {
  scope: "entity" | "inbox" | "missing";
  key: string;
  title: string;
  pictureUrl: string | null;
  avatarKind: RuntimeAvatarKind | null;
  record?: { id: string; title: string; pictureUrl: string | null; showAvatar: boolean };
};

export class LayoutStore {
  runtimeIdentity: RuntimeIdentity | null = null;
  headedByPage = false;

  constructor() {
    makeObservable(this, {
      runtimeIdentity: observable,
      headedByPage: observable,
      setRuntimeIdentity: action,
      clearRuntimeIdentity: action,
      setHeadedByPage: action,
    });
  }

  setHeadedByPage = (headedByPage: boolean) => {
    this.headedByPage = headedByPage;
  };

  setRuntimeIdentity = (runtimeIdentity: RuntimeIdentity) => {
    this.runtimeIdentity = runtimeIdentity;
  };

  clearRuntimeIdentity = (scope: RuntimeIdentity["scope"], key: string) => {
    if (this.runtimeIdentity?.scope === scope && this.runtimeIdentity.key === key) this.runtimeIdentity = null;
  };
}
