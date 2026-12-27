import { notFound } from "next/navigation";

import { pageTitle } from "@/core/navigation/next/page-title";
import { requireAccess } from "@/features/auth/next/require";

export const generateMetadata = pageTitle("NotFoundPage.title");

export default async function MissingPage() {
  await requireAccess();
  notFound();
}
