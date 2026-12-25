import type { BackgroundTaskService } from "@/core/utils/background-task.service";
import type { DocsSectionRepo } from "@/features/mcp-tools/docs-section.repo";
import * as ErrorReporter from "@/core/observability/server";
import { MINUTE_MS } from "@/core/utils/date";
import { isWikiSemanticSearchAvailable } from "./wiki-embedding.service";
import { WIKI_EMBEDDING_VERSION } from "./wiki-embedding-model";
const DOCS_INDEX_SCHEDULE_INTERVAL_MS = MINUTE_MS;
let lastSchedule = 0;

export class DocsSemanticIndexDispatcher {
  constructor(
    private repo: DocsSectionRepo,
    private backgroundTaskService: BackgroundTaskService,
  ) {}

  async schedule(buildHash: string, seeded: boolean): Promise<void> {
    const now = Date.now();
    if (now - lastSchedule < DOCS_INDEX_SCHEDULE_INTERVAL_MS) return;
    lastSchedule = now;
    try {
      if (seeded) {
        if (!isWikiSemanticSearchAvailable() || !(await this.repo.semanticIndexAvailable())) return;
        if ((await this.repo.pendingEmbeddings(buildHash, WIKI_EMBEDDING_VERSION, 1)).length === 0) return;
      }
      await this.backgroundTaskService.dispatch("index-docs-chunks", {});
    } catch (error) {
      ErrorReporter.captureException(error);
    }
  }
}
