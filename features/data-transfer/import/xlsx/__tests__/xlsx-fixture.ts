import type { RecordField, RecordModelView } from "@/features/records/record-model.schema";

export const PROJECT = "10000000-0000-4000-8000-000000000001";
export const COMPANY = "10000000-0000-4000-8000-000000000002";
export const PROJECT_COMPANY = "10000000-0000-4000-8000-000000000003";

let sequence = 100;

function uuid() {
  sequence += 1;
  return `20000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`;
}

function field(label: string, valueType: RecordField["valueType"], extra: Partial<RecordField> = {}): RecordField {
  return {
    id: uuid(),
    typeId: PROJECT,
    label,
    valueType,
    behavior: { kind: "input" },
    required: false,
    archived: false,
    publishedSummary: false,
    options: [],
    position: sequence,
    ...extra,
  };
}

export const fields = {
  name: field("Name", "text", { required: true }),
  notes: field("Notes", "richText"),
  budget: field("Budget", "currency", { format: { currency: "EUR" } }),
  hours: field("Hours", "number"),
  start: field("Start date", "date"),
  kickoff: field("Kickoff", "dateTime"),
  period: field("Period", "dateRange"),
  active: field("Active", "boolean"),
  email: field("Email", "text"),
  website: field("Website", "url"),
  channels: field("Contact details", "channels"),
  status: field("Status", "select", {
    options: [
      { id: "open", label: "Open", color: null, attributes: [] },
      { id: "in-progress", label: "In Bearbeitung", color: null, attributes: [] },
    ],
  }),
  tags: field("Tags", "select", {
    multiple: true,
    options: [
      { id: "a", label: "Alpha", color: null, attributes: [] },
      { id: "b", label: "Beta", color: null, attributes: [] },
    ],
  }),
  lead: field("Lead", "member"),
  score: field("Score", "number", { behavior: { kind: "formula", expression: { kind: "literal", value: null } } }),
  priority: field("Priority", "select", {
    behavior: { kind: "input", defaultValue: { kind: "select", value: "normal" } },
    options: [{ id: "normal", label: "Normal", color: null, attributes: [] }],
  }),
};

export const companyName: RecordField = {
  ...field("Name", "text", { required: true }),
  typeId: COMPANY,
};

export const model: RecordModelView = {
  revision: 7,
  types: [
    {
      id: PROJECT,
      label: "Project",
      pluralLabel: "Projects",
      description: "",
      icon: "list",
      primaryFieldId: fields.name.id,
      parentRelationshipId: null,
      embedded: false,
      navigationVisible: true,
      archived: false,
      position: 0,
    },
    {
      id: COMPANY,
      label: "Company",
      pluralLabel: "Companies",
      description: "",
      icon: "building",
      primaryFieldId: companyName.id,
      parentRelationshipId: null,
      embedded: false,
      navigationVisible: true,
      archived: false,
      position: 1,
    },
  ],
  fields: [...Object.values(fields), companyName],
  relationships: [
    {
      id: PROJECT_COMPANY,
      sourceTypeId: PROJECT,
      targetTypeId: COMPANY,
      sourceLabel: "Companies",
      targetLabel: "Projects",
      sourceCardinality: "many",
      targetCardinality: "many",
      onSourceDelete: "unlink",
      onTargetDelete: "unlink",
      messagesOnSource: false,
      messagesOnTarget: false,
      archived: false,
    },
  ],
  accessPresets: [],
  capabilities: [],
};

export const labels = {
  recordId: "Record ID",
  assignedTo: "Assigned to",
  firstName: "First name",
  lastName: "Last name",
  rangeStart: "From",
  rangeEnd: "Until",
  addressParts: {
    street: "Street and number",
    line2: "Address line 2",
    postalCode: "Postal code",
    city: "City",
    region: "State or region",
    countryCode: "Country",
  },
};

export const addressField = field("Office", "address");
export const PERSON = "10000000-0000-4000-8000-000000000004";

export const personFields = {
  name: field("Name", "text", {
    typeId: PERSON,
    behavior: { kind: "formula", expression: { kind: "literal", value: null } },
  }),
  first: field("First name", "text", { typeId: PERSON }),
  last: field("Last name", "text", { typeId: PERSON }),
  email: field("Email", "text", { typeId: PERSON }),
};

export const personModel: RecordModelView = {
  ...model,
  types: [
    ...model.types,
    {
      id: PERSON,
      label: "Person",
      pluralLabel: "People",
      description: "",
      icon: "user",
      primaryFieldId: personFields.name.id,
      parentRelationshipId: null,
      embedded: false,
      navigationVisible: true,
      archived: false,
      position: 2,
    },
  ],
  fields: [...model.fields, ...Object.values(personFields)],
};

export const CONTACT = "10000000-0000-4000-8000-000000000005";
export const CONTACT_COMPANY = "10000000-0000-4000-8000-000000000006";

export const contactFields = {
  name: field("Contact", "text", { typeId: CONTACT, required: true }),
  channels: field("Contact details", "channels", { typeId: CONTACT }),
};

export function contactModel(label = "Contact", companyLabel = "Company"): RecordModelView {
  const [project, company] = model.types;
  return {
    ...model,
    types: [
      project,
      { ...company, label: companyLabel, pluralLabel: companyLabel },
      { ...project, id: CONTACT, label, pluralLabel: label, primaryFieldId: contactFields.name.id, position: 2 },
    ],
    fields: [...model.fields, { ...contactFields.name, label }, contactFields.channels],
    relationships: [
      ...model.relationships,
      {
        ...model.relationships[0],
        id: CONTACT_COMPANY,
        sourceTypeId: CONTACT,
        sourceLabel: companyLabel,
        targetLabel: label,
        sourceCardinality: "one",
      },
    ],
  };
}
