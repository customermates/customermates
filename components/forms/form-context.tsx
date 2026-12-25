"use client";

import type { FormEvent, FormHTMLAttributes, ReactNode } from "react";
import type { BaseFormStore } from "@/core/base/base-form.store";

import { createContext, useContext, useRef } from "react";
import { observer } from "mobx-react-lite";

import { useNavigationGuard } from "@/components/modal/use-navigation-guard";
import { cn } from "@/core/utils/cn";
import { runUserAction } from "@/core/errors/report-application-error";

import { focusFirstInvalidField } from "./focus-first-invalid-field";

type AppFormProps = Omit<FormHTMLAttributes<HTMLFormElement>, "onInput" | "onSubmit"> & {
  store: BaseFormStore;
  children: ReactNode;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
};

const FormContext = createContext<BaseFormStore | null>(null);

export function AppFormProvider({ store, children }: { store: BaseFormStore; children?: ReactNode }) {
  useNavigationGuard(store);
  return <FormContext.Provider value={store}>{children}</FormContext.Provider>;
}

export function useAppForm<T extends object = object>(): BaseFormStore<T> | null {
  return useContext(FormContext) as BaseFormStore<T> | null;
}

export const AppForm = observer(({ store, onSubmit, className, children, ...props }: AppFormProps) => {
  const handleSubmit = onSubmit ?? store.onSubmit;
  const wroteOn = useRef(false);

  return (
    <AppFormProvider store={store}>
      <form
        noValidate
        {...props}
        className={cn("contents", className)}
        onInput={() => {
          wroteOn.current = true;
        }}
        onSubmit={(event) => {
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          if (!handleSubmit || store.isLoading || store.waitsForUploads) return;
          const formElement = event.currentTarget;
          wroteOn.current = false;
          runUserAction(async () => {
            await handleSubmit(event);
            if (store.error && !wroteOn.current) focusFirstInvalidField(formElement);
          });
        }}
      >
        {children}
      </form>
    </AppFormProvider>
  );
});
