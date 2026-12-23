import { action, makeObservable, observable, toJS } from "mobx";

import type { RootStore } from "@/core/stores/root.store";
import type { RecordModelView, RecordRelationship } from "@/features/records/record-model.schema";
import type { RecordRelationshipPath, RecordPathStep } from "@/features/records/record-relationship-path.schema";
import type { ConfigurationChange, ConfigurationPreview } from "@/features/records/configuration.schema";

import { ModelChangeStore } from "./model-change.store";
import { recordInvariant } from "@/features/records/record-invariant";
import { relationshipDefinition, typeDefinition } from "./configure-model";

const empty = () => ({
  mode: "direct" as "direct" | "path",
  path: [] as RecordPathStep[],
  id: undefined as string | undefined,
  targetTypeId: "",
  sourceLabel: "",
  targetLabel: "",
  sourceCardinality: "many" as "one" | "many",
  targetCardinality: "many" as "one" | "many",
  onSourceDelete: "unlink" as "unlink" | "restrict" | "cascade",
  onTargetDelete: "unlink" as "unlink" | "restrict" | "cascade",
  messagesOnSource: false,
  messagesOnTarget: false,
});
export class RelationshipModalStore extends ModelChangeStore<ReturnType<typeof empty>> {
  sourceTypeId = "";
  constructor(
    root: RootStore,
    model: RecordModelView,
    completed: (preview: ConfigurationPreview) => Promise<void>,
    canRenewSummaries = false,
    onModelRefreshed?: (model: RecordModelView) => void,
  ) {
    super(root, empty(), model, completed, canRenewSummaries, onModelRefreshed);
    makeObservable(this, { sourceTypeId: observable, edit: action, editPath: action });
  }
  edit = (model: RecordModelView, typeId: string, relationship?: RecordRelationship, targetTypeId?: string) => {
    this.resetModel(model);
    this.sourceTypeId = relationship?.sourceTypeId ?? typeId;
    this.onInitOrRefresh(
      relationship
        ? { ...empty(), ...relationshipDefinition(relationship) }
        : { ...empty(), ...(targetTypeId ? { targetTypeId } : {}) },
    );
    this.open();
  };
  editPath = (model: RecordModelView, typeId: string, path: RecordRelationshipPath) => {
    this.resetModel(model);
    this.sourceTypeId = typeId;
    this.onInitOrRefresh({
      ...empty(),
      mode: "path",
      id: path.id,
      sourceLabel: path.label,
      path: path.path,
    });
    this.open();
  };
  protected override validateDraft() {
    if (this.form.mode !== "path" || this.form.path.length) return [];
    return [{ path: ["path"], message: this.t("RecordModel.relationshipEditor.pathRequired") }];
  }
  protected override requiredFields() {
    if (this.form.mode === "path") return [{ id: "sourceLabel" as const, message: this.t("RecordModel.nameRequired") }];
    const label = this.t("RecordModel.relationshipEditor.labelRequired");
    return [
      { id: "targetTypeId" as const, message: this.t("RecordModel.relationshipEditor.listRequired") },
      { id: "sourceLabel" as const, message: label },
      { id: "targetLabel" as const, message: label },
    ];
  }
  protected override formPath([definition, ...rest]: PropertyKey[]): PropertyKey[] {
    if (definition === "relationship") return rest;
    const [, , key] = rest;
    return key === "label" ? ["sourceLabel"] : key === "path" ? ["path"] : [];
  }
  protected projectLatestModel(model: RecordModelView) {
    const source = model.types.find((type) => type.id === this.sourceTypeId);
    if (!source) return null;
    if (!this.form.id) return toJS(this.savedState);
    const projected = new RelationshipModalStore(this.rootStore, model, async () => {});
    if (this.form.mode === "path") {
      const latest = source.relationshipPaths?.find((path) => path.id === this.form.id);
      if (!latest) return null;
      projected.editPath(model, this.sourceTypeId, latest);
    } else {
      const latest = model.relationships.find((relation) => relation.id === this.form.id);
      if (!latest) return null;
      projected.edit(model, this.sourceTypeId, latest);
    }
    this.sourceTypeId = projected.sourceTypeId;
    return toJS(projected.form);
  }
  operations(): ConfigurationChange["operations"] {
    const { mode, path, ...relationship } = this.form;
    if (mode === "path") {
      const type = recordInvariant(this.model.types.find((type) => type.id === this.sourceTypeId));
      const definition = {
        id: this.form.id ?? "$relationshipPath",
        label: this.form.sourceLabel,
        path,
      };
      const current = typeDefinition(type);
      return [
        {
          operation: "putType",
          type: {
            ...current,
            relationshipPaths: [
              ...(current.relationshipPaths ?? []).filter((path) => path.id !== definition.id),
              definition,
            ],
          },
        },
      ];
    }
    return [
      {
        operation: "putRelationship",
        relationship: {
          ...relationship,
          id: this.form.id ?? "$relationship",
          sourceTypeId: this.sourceTypeId,
        },
      },
    ];
  }
}
