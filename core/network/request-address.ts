import { clientAddress } from "./client-address";

export function requestAddress(request: Request): string | null {
  return clientAddress(request.headers);
}
