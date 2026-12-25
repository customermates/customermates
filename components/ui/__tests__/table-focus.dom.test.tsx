import type { CSSProperties } from "react";
import type { Root } from "react-dom/client";

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Table, TableBody, TableCell, TableRow } from "../table";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const FRAME = { left: 100, width: 400 };
const [START, END] = [FRAME.left + 12, FRAME.left + FRAME.width - 48];

let root: Root | undefined;
let pressed = false;

function mount({ left, width, cell }: { left: number; width: number; cell?: CSSProperties }) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(
      <Table>
        <TableBody>
          <TableRow>
            <TableCell style={cell}>
              <button type="button">Edit website</button>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
  });
  const frame = host.querySelector<HTMLElement>('[data-slot="table-container"]')!;
  const control = host.querySelector<HTMLElement>("button")!;
  frame.style.scrollPaddingLeft = "12px";
  frame.style.scrollPaddingRight = "48px";
  Object.defineProperty(frame, "clientWidth", { value: FRAME.width });
  frame.getBoundingClientRect = () => new DOMRect(FRAME.left, 0, FRAME.width, 200);
  control.getBoundingClientRect = () => new DOMRect(left, 40, width, 24);
  frame.scrollLeft = 200;
  act(() => control.focus());
  return frame.scrollLeft - 200;
}

beforeEach(() => {
  pressed = false;
  const { matches } = Element.prototype;
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
    if (selector === ":focus-visible") return this === document.activeElement;
    if (selector === ":active") return pressed;
    return matches.call(this, selector);
  });
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("a control in a table that takes the keyboard", () => {
  it("comes into view as a whole when it stands out on the right", () => {
    expect(mount({ left: END - 30, width: 120 })).toBe(90);
  });

  it("comes into view as a whole when it stands out on the left", () => {
    expect(mount({ left: START - 65, width: 120 })).toBe(-65);
  });

  it("shows its beginning when it is wider than the room", () => {
    expect(mount({ left: END - 30, width: 392 })).toBe(END - 30 - START);
  });

  it("moves nothing when it is whole already", () => {
    expect(mount({ left: START, width: END - START })).toBe(0);
  });

  it("moves nothing for the mouse", () => {
    pressed = true;
    expect(mount({ left: END - 30, width: 120 })).toBe(0);
  });

  it("moves nothing in the column that always stands at the edge", () => {
    expect(mount({ left: END + 10, width: 32, cell: { position: "sticky" } })).toBe(0);
  });
});
