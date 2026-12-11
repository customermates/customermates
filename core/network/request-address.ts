import { clientAddress } from "./client-address";

export function requestAddress(request: Request): string {
  return clientAddress(request.headers) ?? "unknown";
}
