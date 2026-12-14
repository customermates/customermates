import { CTASection } from "@/components/marketing/cta-section";

type ClosingProps = {
  action: string;
  buttonLeftHref: string;
  buttonLeftText: string;
  buttonRightHref: string;
  buttonRightText: string;
  description: string;
  eyebrow: string;
  hint: string;
};

export function HomepageClosing(props: ClosingProps) {
  return <CTASection {...props} id="get-started" />;
}
