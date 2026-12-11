import { PublicLinkUnavailable } from "./public-link-frame";

export default function PublicLinkNotFound() {
  return <PublicLinkUnavailable rateLimited={false} />;
}
