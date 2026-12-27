import { pageTitle } from "@/core/navigation/next/page-title";
import { NotFoundPageView } from "@/components/shared/not-found-page-view";
import { RecordUnavailableBreadcrumb } from "@/components/records/record-unavailable-breadcrumb";

export const generateMetadata = pageTitle("NotFoundPage.title");

export default function NotFound() {
  return (
    <>
      <RecordUnavailableBreadcrumb kind="missing" />

      <NotFoundPageView />
    </>
  );
}
