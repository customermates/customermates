import type { CompanyWidget } from "./widget.schema";

export abstract class GetCompanyWidgetsRepo {
  abstract getCompanyWidgets(): Promise<CompanyWidget[]>;
}
