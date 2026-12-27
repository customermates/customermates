import type { BlogPost } from "@/core/fumadocs/schemas/blog-posts";
import type { ContentLocale } from "@/i18n/locale-registry";

import { LinkCard } from "@/components/marketing/link-card";
import { PostCardDate } from "@/components/marketing/post-card-date";
import { TagList } from "@/components/marketing/tag-list";

type Props = BlogPost & {
  description?: string;
  featured?: boolean;
  locale: ContentLocale;
  title: string;
  url: string;
};

export function BlogPostCard({ author, date, description, featured, locale, tags, title, url }: Props) {
  return (
    <LinkCard
      foot={tags.length > 0 ? <TagList tags={tags} /> : null}
      heading="h2"
      href={url}
      meta={
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <span className="truncate">{author}</span>

          <PostCardDate date={String(date)} locale={locale} />
        </div>
      }
      size={featured ? "lg" : "default"}
      text={description}
      title={title}
    />
  );
}
