import ts from "typescript";

import { parseSource, readSourceText } from "../walk";
import { lineOf, type Finding } from "./finding";

export type ModelOwners = Readonly<Record<string, string | readonly string[]>>;

export type PrismaWrite = { model: string; file: string; line: number; operation: string };

const WRITE_METHODS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
]);

const SQL_WRITE = /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"(\w+)"/gi;

export const prismaModels = (schema: string): string[] =>
  [...schema.matchAll(/^model\s+(\w+)\s*\{/gm)].map(([, name]) => name);

const delegateOf = (model: string) => model.charAt(0).toLowerCase() + model.slice(1);

export function prismaWrites(file: string, models: readonly string[], text = readSourceText(file)): PrismaWrite[] {
  const delegates = new Map(models.map((model) => [delegateOf(model), model]));
  const source = parseSource(file, text);
  const writes: PrismaWrite[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { expression: target, name: method } = node.expression;
      const model = ts.isPropertyAccessExpression(target) ? delegates.get(target.name.text) : undefined;
      if (model && WRITE_METHODS.has(method.text))
        writes.push({ model, file, line: lineOf(source, node), operation: method.text });
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node))
      for (const [, statement, table] of node.text.matchAll(SQL_WRITE))
        if (models.includes(table))
          writes.push({
            model: table,
            file,
            line: lineOf(source, node),
            operation: statement.toUpperCase().replace(/\s+/g, " "),
          });
    ts.forEachChild(node, visit);
  };

  visit(source);
  return writes;
}

export function modelOwnerFindings(models: readonly string[], owners: ModelOwners): Finding[] {
  const unowned = models.filter((model) => !(model in owners));
  const gone = Object.keys(owners).filter((model) => !models.includes(model));
  return [
    ...unowned.map((model) => ({ place: model, problem: `${model} has no owner, name the one file that writes it` })),
    ...gone.map((model) => ({ place: model, problem: `${model} has an owner and is no model any more` })),
  ];
}

export function foreignWriteFindings(writes: readonly PrismaWrite[], owners: ModelOwners): Finding[] {
  return writes.flatMap(({ model, file, line, operation }) => {
    const allowed = [owners[model] ?? []].flat();
    if (allowed.includes(file)) return [];
    const problem = `${file}:${line} ${operation} on ${model}, written only by ${allowed.join(", ") || "nobody"}`;
    return [{ place: file, problem }];
  });
}
