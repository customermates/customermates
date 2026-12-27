import type { RecordSuggestionSignals } from "@/ee/agent-chat/record-suggestion-signals";
import type { WorkspaceSetupRepo } from "./workspace-setup.repo";
import type { WorkspaceSetupRecord } from "./workspace-setup.schema";

import { runInTransaction } from "@/core/decorators/transaction-runner";

import { LIST_SETUP_PHASES, setupDataChoice } from "./workspace-setup-inputs";
import { SETTLED_SETUP_PHASES } from "./workspace-setup-phases";

function listsBuilt({ phases, status }: WorkspaceSetupRecord): boolean {
  return (
    status !== "building" ||
    LIST_SETUP_PHASES.every((phase) => SETTLED_SETUP_PHASES.has(phases[phase]?.status ?? "pending"))
  );
}

export class OwnListImport {
  constructor(
    private setups: Pick<WorkspaceSetupRepo, "findCurrent">,
    private lists: Pick<RecordSuggestionSignals, "contactsStep">,
  ) {}

  async path(): Promise<string | null> {
    const setup = await this.setups.findCurrent();
    if (!setup || setupDataChoice(setup.answers) !== "ownList" || !listsBuilt(setup)) return null;
    const contacts = await runInTransaction(() => this.lists.contactsStep(), { readOnly: true });
    return contacts && !contacts.added ? `/records/${contacts.typeId}?import=true` : null;
  }
}
