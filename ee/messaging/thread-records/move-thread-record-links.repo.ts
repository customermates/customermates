export abstract class MoveThreadRecordLinksRepo {
  abstract moveThreadRecordLinksUnscoped(args: {
    companyId: string;
    fromThreadId: string;
    toThreadId: string;
  }): Promise<void>;
}
