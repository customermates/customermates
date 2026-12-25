import { Fragment, type ReactNode } from "react";

const URL_RE = /(https?:\/\/[^\s<]+)/g;
const MARKS_AFTER_A_LINK = ".,!?;:…'\"“”‘’«»‹›>";
const BRACKETS = ["()", "[]", "{}"];

function closesBracketBeforeLink(link: string): boolean {
  return BRACKETS.some(([open, close]) => link.endsWith(close) && link.split(close).length > link.split(open).length);
}

function withoutMarksAfterLink(text: string): string {
  let link = text;
  while (MARKS_AFTER_A_LINK.includes(link.slice(-1)) || closesBracketBeforeLink(link)) link = link.slice(0, -1);
  return link;
}

function linkifyText(text: string): ReactNode[] {
  return text.split(URL_RE).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;

    const url = withoutMarksAfterLink(part);
    return (
      <Fragment key={i}>
        <a className="underline underline-offset-2" href={url} rel="noreferrer noopener nofollow" target="_blank">
          {url}
        </a>

        {part.slice(url.length)}
      </Fragment>
    );
  });
}

export function MessageText({ text }: { text: string }) {
  return <p className="whitespace-pre-wrap">{linkifyText(text)}</p>;
}
