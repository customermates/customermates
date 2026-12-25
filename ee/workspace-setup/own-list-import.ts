import type { RecordSuggestionSignals } from "@/ee/agent-chat/record-suggestion-signals";
import type { WorkspaceSetupRepo } from "./workspace-setup.repo";

import { runInTransaction } from "@/core/decorators/transaction-runner";

import { setupDataChoice } from "./workspace-setup-inputs";

export class OwnListImport {
  constructor(
    private setups: Pick<WorkspaceSetupRepo, "findCurrent">,
    private lists: Pick<RecordSuggestionSignals, "contactsStep">,
  ) {}

  async path(): Promise<string | null> {
    const setup = await this.setups.findCurrent();
    if (!setup || setupDataChoice(setup.answers) !== "ownList") return null;
    const contacts = await runInTransaction(() => this.lists.contactsStep(), { readOnly: true });
    return contacts ? `/records/${contacts.typeId}?import=true` : null;
  }
}
