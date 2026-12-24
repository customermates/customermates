import { action, makeObservable, observable, toJS } from "mobx";

import type { RootStore } from "@/core/stores/root.store";
import type { RecordModelView, RecordType } from "@/features/records/record-model.schema";
import type { ConfigurationChange, ConfigurationPreview } from "@/features/records/configuration.schema";
import type { ChipColor } from "@/constants/chip-colors";

import { ModelChangeStore } from "./model-change.store";
import { configureFieldOrder, moveConfigureField, reorderFieldOperations, typeDefinition } from "./configure-model";
import { suggestListPlural } from "./list-plural";

const initialType = () => ({
  name: "",
  pluralName: "",
  description: "",
  icon: "folder",
  accessPresetId: "private",
  navigationVisible: true,
  pictureFieldId: "__none__",
  recordNameFieldId: "__none__",
  color: "secondary" as ChipColor,
  fieldOrder: [] as string[],
});
const FORM_IDS: Partial<Record<string, string>> = {
  label: "name",
  pluralLabel: "pluralName",
  description: "description",
  "relationship.targetLabel": "pluralName",
};
export class TypeModalStore extends ModelChangeStore<ReturnType<typeof initialType>> {
  original: RecordType | null = null;
  parentTypeId: string | null = null;
  constructor(
    root: RootStore,
    model: RecordModelView,
    completed: (preview: ConfigurationPreview, isCurrentSession?: () => boolean) => Promise<void>,
    canRenewSummaries = false,
    onModelRefreshed?: (model: RecordModelView) => void,
  ) {
    super(root, initialType(), model, completed, canRenewSummaries, onModelRefreshed);
    makeObservable(this, {
      original: observable.ref,
      parentTypeId: observable,
      editSublist: action,
      renameList: action,
      edit: action,
      moveField: action,
    });
  }
  edit = (model: RecordModelView, type: RecordType | null) => {
    this.resetModel(model);
    this.original = type;
    this.parentTypeId = null;
    this.immediateApply = !type;
    this.onInitOrRefresh(
      type
        ? {
            ...initialType(),
            name: type.label,
            pluralName: type.pluralLabel,
            description: type.description,
            icon: type.icon,
            navigationVisible: type.navigationVisible,
            recordNameFieldId: type.primaryFieldId ?? "__none__",
            color: type.color ?? "secondary",
            pictureFieldId:
              model.capabilities
                .find((binding) => binding.kind === "avatar" && binding.typeId === type.id)
                ?.fields.find((field) => field.role === "image")?.fieldId ?? "__none__",
            fieldOrder: configureFieldOrder(model, type.id),
          }
        : initialType(),
    );
    this.open();
  };
  editSublist = (model: RecordModelView, parentTypeId: string) => {
    this.edit(model, null);
    this.parentTypeId = parentTypeId;
  };
  get parentType() {
    return this.model.types.find((type) => type.id === this.parentTypeId);
  }
  get pictureFields() {
    return this.model.fields.filter(
      (field) =>
        field.typeId === this.original?.id &&
        !field.archived &&
        field.valueType === "url" &&
        (!field.multiple || field.id === this.savedState.pictureFieldId),
    );
  }
  get recordNameFields() {
    return this.model.fields.filter(
      (field) =>
        field.typeId === this.original?.id &&
        !field.archived &&
        field.valueType === "text" &&
        (!field.multiple || field.id === this.savedState.recordNameFieldId),
    );
  }
  get canEditRecordPicture() {
    return this.rootStore.userStore?.user?.role?.isSystemRole === true;
  }
  protected override requiredFields() {
    return [{ id: "name" as const, message: this.t("RecordModel.nameRequired") }];
  }
  protected override formPath(path: PropertyKey[]): PropertyKey[] {
    const id = FORM_IDS[path.filter((key) => key !== "type").join(".")];
    return id ? [id] : [];
  }
  protected projectLatestModel(model: RecordModelView) {
    if (!this.original) return toJS(this.savedState);
    const latest = model.types.find((type) => type.id === this.original?.id);
    if (!latest) return null;
    const projected = new TypeModalStore(this.rootStore, model, async () => {});
    projected.edit(model, latest);
    this.original = latest;
    return toJS(projected.form);
  }
  private suggestPlural(name: string) {
    return suggestListPlural(name, this.rootStore.localeStore.locale);
  }
  renameList = (name: string) => {
    const plural = this.form.pluralName.trim();
    const following = !plural || plural === this.suggestPlural(this.form.name);
    this.onChange("name", name);
    if (following) this.onChange("pluralName", this.suggestPlural(name));
  };
  moveField = (activeId: string, overId: string) => {
    this.onChange("fieldOrder", moveConfigureField(this.form.fieldOrder, activeId, overId));
  };
  operations(): ConfigurationChange["operations"] {
    if (this.original) {
      const binding = this.model.capabilities.find(
        (candidate) => candidate.kind === "avatar" && candidate.typeId === this.original?.id,
      );
      const previous = binding?.fields.find((field) => field.role === "image")?.fieldId ?? "";
      const pictureFieldId = this.form.pictureFieldId === "__none__" ? "" : this.form.pictureFieldId;
      return [
        {
          operation: "putType",
          type: {
            ...typeDefinition(this.original),
            label: this.form.name,
            pluralLabel: this.form.pluralName.trim() || this.suggestPlural(this.form.name),
            description: this.form.description,
            icon: this.form.icon,
            navigationVisible: this.form.navigationVisible,
            primaryFieldId: this.form.recordNameFieldId === "__none__" ? null : this.form.recordNameFieldId,
            color: this.form.color,
          },
        },
        ...reorderFieldOperations(this.model, this.original.id, this.form.fieldOrder),
        ...(previous !== pictureFieldId
          ? [
              {
                operation: "putCapability" as const,
                capability: {
                  id: binding?.id ?? "$avatar",
                  kind: "avatar" as const,
                  typeId: this.original.id,
                  fields: pictureFieldId ? [{ role: "image", fieldId: pictureFieldId }] : [],
                },
              },
            ]
          : []),
      ];
    }
    const pluralLabel = this.form.pluralName.trim() || this.suggestPlural(this.form.name);
    const parent = this.parentType;
    if (parent) {
      return [
        {
          operation: "createType",
          reference: "$type",
          label: this.form.name,
          pluralLabel,
          description: this.form.description,
          icon: this.form.icon,
          embedded: true,
          navigationVisible: false,
          accessPresetId: null,
        },
        {
          operation: "putRelationship",
          relationship: {
            id: "$parentRelationship",
            sourceTypeId: "$type",
            targetTypeId: parent.id,
            sourceLabel: parent.label,
            targetLabel: pluralLabel,
            sourceCardinality: "one",
            targetCardinality: "many",
            onSourceDelete: "unlink",
            onTargetDelete: "cascade",
            messagesOnSource: false,
            messagesOnTarget: false,
            archived: false,
          },
        },
        {
          operation: "putType",
          type: {
            id: "$type",
            label: this.form.name,
            pluralLabel,
            description: this.form.description,
            icon: this.form.icon,
            primaryFieldId: "$type.name",
            parentRelationshipId: "$parentRelationship",
            embedded: true,
            navigationVisible: false,
            archived: false,
            position: Math.max(-1, ...this.model.types.map((type) => type.position)) + 1,
          },
        },
      ];
    }
    return [
      {
        operation: "createType",
        reference: "$type",
        label: this.form.name,
        pluralLabel: this.form.pluralName.trim() || this.suggestPlural(this.form.name),
        description: this.form.description,
        icon: this.form.icon,
        embedded: false,
        accessPresetId: this.form.accessPresetId === "private" ? null : this.form.accessPresetId,
      },
    ];
  }
}
