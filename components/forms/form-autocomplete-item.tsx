"use client";

import type { ReactElement, ReactNode } from "react";
import { createElement } from "react";

type Props = {
  textValue?: string;
  children: ReactNode;
};

export function FormAutocompleteItem({ textValue, children }: Props): ReactElement<Props> {
  // eslint-disable-next-line react/no-children-prop -- textValue and children travel to the inner item as one props object
  return createElement(AutocompleteItemInner, { textValue, children });
}

function AutocompleteItemInner({ children }: { textValue?: string; children: ReactNode }) {
  return <span>{children}</span>;
}
