import { Fragment } from "react";

const WHOLE_WORD_LENGTH = 15;

const wordWithHyphen = /(\S*-\S*)/u;
const shortPrefixCompound = /^\P{L}*\p{L}{1,3}-\p{L}+[^\s-]*-?/u;

type Props = {
  text: string;
};

function keptTogether(word: string): string {
  if (word.length <= WHOLE_WORD_LENGTH) return word;
  return shortPrefixCompound.exec(word)?.[0] ?? "";
}

export function HeadingText({ text }: Props) {
  return text.split(wordWithHyphen).map((part, index) => {
    const whole = part.includes("-") ? keptTogether(part) : "";
    if (!whole) return part;

    return (
      <Fragment key={index}>
        <span className="inline-block max-w-full">{whole}</span>

        {part.slice(whole.length)}
      </Fragment>
    );
  });
}
