import type { FormEvent } from "react";
import type { RootStore } from "@/core/stores/root.store";
import type { CreateAgentRunnerData } from "@/features/agent-runners/agent-runner.schema";

import { action, makeObservable, observable, runInAction, toJS } from "mobx";
import { Resource } from "@/generated/prisma";

import { BaseModalStore } from "@/core/base/base-modal.store";
import { AGENT_RUNNER_JOB_MINUTES } from "@/features/agent-runners/agent-runner.schema";

const BLANK_RUNNER: CreateAgentRunnerData = { name: "", maxJobMinutes: AGENT_RUNNER_JOB_MINUTES.default };

export class AgentRunnerModalStore extends BaseModalStore<CreateAgentRunnerData> {
  public createdToken: string | null = null;
  public serverUrl: string | null = null;

  constructor(rootStore: RootStore) {
    super(rootStore, BLANK_RUNNER, Resource.api, { register: false });

    makeObservable(this, {
      createdToken: observable,
      serverUrl: observable,

      add: action,
      onSubmit: action,
    });
  }

  add = () => {
    this.createdToken = null;
    this.serverUrl = null;
    this.openWith({ ...BLANK_RUNNER });
  };

  onSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    this.setIsLoading(true);

    try {
      const result = await this.rootStore.agentRunnerActions.createAgentRunnerAction(toJS(this.form));

      if (result.ok) {
        runInAction(() => {
          this.createdToken = result.data.token;
          this.serverUrl = result.data.url;
          this.form.name = "";
          this.form.maxJobMinutes = AGENT_RUNNER_JOB_MINUTES.default;
        });
        await this.rootStore.agentRunnersStore.refresh();
      } else this.setError(result.error);
    } finally {
      this.setIsLoading(false);
    }
  };
}
