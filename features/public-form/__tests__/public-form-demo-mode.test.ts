import { describe, expect, it } from "vitest";

import { isAllowedInDemoMode } from "@/core/decorators/allow-in-demo-mode.decorator";

import { DisablePublicFormInteractor } from "../disable-public-form.interactor";
import { GetPublicFormEditorInteractor } from "../get-public-form-editor.interactor";
import { GetPublicFormInteractor } from "../get-public-form.interactor";
import { ListPublicFormsInteractor } from "../list-public-forms.interactor";
import { ReadPublicFormInteractor } from "../read-public-form.interactor";
import { SubmitPublicFormInteractor } from "../submit-public-form.interactor";
import { UpsertPublicFormInteractor } from "../upsert-public-form.interactor";

describe("Public form demo-mode policy", () => {
  it("lets the demo open every form while keeping every write blocked", () => {
    expect(isAllowedInDemoMode(GetPublicFormEditorInteractor)).toBe(true);
    expect(isAllowedInDemoMode(GetPublicFormInteractor)).toBe(true);
    expect(isAllowedInDemoMode(ListPublicFormsInteractor)).toBe(true);
    expect(isAllowedInDemoMode(ReadPublicFormInteractor)).toBe(true);

    expect(isAllowedInDemoMode(UpsertPublicFormInteractor)).toBe(false);
    expect(isAllowedInDemoMode(DisablePublicFormInteractor)).toBe(false);
    expect(isAllowedInDemoMode(SubmitPublicFormInteractor)).toBe(false);
  });
});
