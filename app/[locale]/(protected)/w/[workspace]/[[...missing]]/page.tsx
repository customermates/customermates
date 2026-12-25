import { notFound } from "next/navigation";

import { requireAccess } from "@/features/auth/next/require";

export default async function MissingPage() {
  await requireAccess();
  notFound();
}
