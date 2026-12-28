import { MarketingSection } from "@/components/marketing/marketing-section";
import { AppLink } from "@/components/shared/app-link";

export type TopicIndexGroup = {
  id: string;
  items: { href: string; name: string }[];
  title: string;
};

type Props = {
  groups: TopicIndexGroup[];
  title: string;
};

export function TopicIndex({ groups, title }: Props) {
  return (
    <MarketingSection className="mk-section-tight" headerAlign="start" title={title}>
      <div className="gap-x-8 sm:columns-2 lg:columns-3" data-topic-index="">
        {groups.map((group) => (
          <section key={group.id} aria-labelledby={`topic-${group.id}`} className="mb-10 break-inside-avoid">
            <h3 className="mb-3 text-base font-semibold tracking-tight text-foreground" id={`topic-${group.id}`}>
              {group.title}
            </h3>

            <ul className="space-y-1">
              {group.items.map((item) => (
                <li key={item.href}>
                  <AppLink className="inline-block py-1 text-sm leading-6" href={item.href}>
                    {item.name}
                  </AppLink>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </MarketingSection>
  );
}
