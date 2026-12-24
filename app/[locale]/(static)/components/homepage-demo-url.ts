import { localDemoBaseUrl } from "@/components/marketing/product-demo-src";
import { PUBLIC_DEMO_ORIGIN } from "@/core/config/brand";

export function homepageDemoBaseUrl(): string {
  return localDemoBaseUrl() ?? PUBLIC_DEMO_ORIGIN;
}
