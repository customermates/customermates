import { headers } from "next/headers";

import { isPhoneRequest } from "@/core/network/phone-request";
import { PhoneRequestProvider } from "@/hooks/phone-request-context";

export const dynamic = "force-dynamic";

export default async function ProtectedLayout({ children }: { children: React.ReactNode }) {
  return <PhoneRequestProvider phone={isPhoneRequest(await headers())}>{children}</PhoneRequestProvider>;
}
