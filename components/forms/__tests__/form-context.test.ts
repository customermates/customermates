import type { ComponentProps, ComponentType, ReactNode } from "react";
import type { Root as ReactRoot } from "react-dom/client";
import type { BaseFormStore } from "@/core/base/base-form.store";

import { act, createElement } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const captureException = vi.hoisted(() => vi.fn());

vi.mock("@/core/observability/browser", () => ({ captureException }));
vi.mock("@/components/modal/use-navigation-guard", () => ({
  useNavigationGuard: vi.fn(),
}));

import { AppForm, AppFormProvider, useAppForm } from "../form-context";
import { registerApplicationErrorHandler } from "@/core/errors/report-application-error";

type TestAppFormProps = Omit<ComponentProps<typeof AppForm>, "children"> & {
  children?: ReactNode;
};
const TestAppForm = AppForm as ComponentType<TestAppFormProps>;

let root: ReactRoot | undefined;
let container: HTMLDivElement | undefined;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  captureException.mockClear();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.unstubAllGlobals();
});

describe("AppForm submission boundary", () => {
  it("provides an inline editor store inside the parent form without nesting forms", () => {
    const parent = {} as BaseFormStore;
    const child = {} as BaseFormStore;
    const InlineField = () => createElement("input", { "data-has-store": useAppForm() === child });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        createElement(
          TestAppForm,
          { store: parent },
          createElement(AppFormProvider, { store: child }, createElement(InlineField)),
        ),
      );
    });
    expect(container.querySelectorAll("form")).toHaveLength(1);
    expect(container.querySelector("[data-has-store=true]")).not.toBeNull();
  });

  it("submits a portaled child form without submitting its parent", () => {
    const parentSubmit = vi.fn();
    const childSubmit = vi.fn();
    const parent = { onSubmit: parentSubmit } as unknown as BaseFormStore;
    const child = { onSubmit: childSubmit } as unknown as BaseFormStore;
    container = document.createElement("div");
    document.body.append(container);
    const portal = document.createElement("div");
    container.append(portal);
    const mount = document.createElement("div");
    container.append(mount);
    root = createRoot(mount);
    act(() => {
      root?.render(
        createElement(
          TestAppForm,
          { store: parent },
          createPortal(createElement(TestAppForm, { store: child }, "Child"), portal),
        ),
      );
    });
    const form = portal.querySelector("form");
    expect(form).not.toBeNull();
    act(() => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(childSubmit).toHaveBeenCalledTimes(1);
    expect(parentSubmit).not.toHaveBeenCalled();
  });

  it("reports a rejected store submission instead of dropping its promise", async () => {
    const error = new TypeError("Failed to fetch");
    const onSubmit = vi.fn().mockRejectedValue(error);
    const seen: unknown[] = [];
    const unregister = registerApplicationErrorHandler((reported) => seen.push(reported));
    const store = { onSubmit } as unknown as BaseFormStore;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    act(() => {
      root?.render(createElement(TestAppForm, { store }, createElement("button", { type: "submit" }, "Save")));
    });

    const form = container.querySelector("form");
    expect(form).not.toBeNull();
    act(() => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    await vi.waitFor(() => expect(seen).toEqual([error]));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(captureException).not.toHaveBeenCalled();
    unregister();
  });

  it("saves once when the form is submitted again while it is being saved", () => {
    const store = { isLoading: false } as unknown as BaseFormStore;
    const onSubmit = vi.fn(() => {
      store.isLoading = true;
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root?.render(createElement(TestAppForm, { store, onSubmit })));
    const form = container.querySelector("form");
    const submit = () => {
      const event = new Event("submit", { bubbles: true, cancelable: true });
      act(() => {
        form?.dispatchEvent(event);
      });
      return event;
    };

    submit();
    expect(submit().defaultPrevented).toBe(true);
    expect(onSubmit).toHaveBeenCalledOnce();

    store.isLoading = false;
    submit();
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it.each([
    { name: "moves the cursor to the field with the mistake when saving fails", writesOn: false, focused: "title" },
    { name: "leaves the cursor in a text somebody goes on writing meanwhile", writesOn: true, focused: "text" },
  ])("$name", async ({ writesOn, focused }) => {
    const scrollIntoView = vi.fn();
    vi.stubGlobal("requestAnimationFrame", (draw: () => void) => draw());
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    const store = {} as BaseFormStore;
    let fail!: () => void;
    const onSubmit = () =>
      new Promise<void>((resolve) => {
        fail = () => {
          store.error = { errors: ["Enter a title"] };
          resolve();
        };
      });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() =>
      root?.render(
        createElement(
          TestAppForm,
          { store, onSubmit },
          createElement("input", { "aria-invalid": "true", id: "title" }),
          createElement("textarea", { id: "text" }),
        ),
      ),
    );
    const text = container.querySelector("textarea");
    const send = (type: string, target?: Element | null) =>
      act(() => {
        target?.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
      });
    text?.focus();
    send("input", text);
    send("submit", container.querySelector("form"));
    if (writesOn) send("input", text);
    await act(async () => {
      fail();
      await Promise.resolve();
    });

    expect(document.activeElement?.id).toBe(focused);
    expect(scrollIntoView).toHaveBeenCalledTimes(writesOn ? 0 : 1);
  });
});
