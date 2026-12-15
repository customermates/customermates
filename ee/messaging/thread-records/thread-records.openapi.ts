import { operation } from "@/features/records/records.openapi";
import {
  ReadThreadRecordsSchema,
  MutateThreadRecordsSchema,
  ThreadRecordsResultSchema,
  ThreadRecordMutationResultSchema,
} from "./thread-records.schema";

export const threadRecordApiPaths = {
  "/v1/messaging/record-links/read": {
    post: operation(
      "readConversationRecords",
      "Read accessible conversation records",
      ReadThreadRecordsSchema,
      ThreadRecordsResultSchema,
      {
        tag: "record-links",
        read: true,
        requires: "read access to inbox messages; only records of readable lists are returned.",
      },
    ),
  },
  "/v1/messaging/record-links/mutate": {
    post: operation(
      "mutateConversationRecords",
      "Link or unlink one conversation record",
      MutateThreadRecordsSchema,
      ThreadRecordMutationResultSchema,
      {
        tag: "record-links",
        requires: "read and edit access to inbox messages, and edit access to the record's list.",
      },
    ),
  },
};
