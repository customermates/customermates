import { Prisma } from "@/generated/prisma";

type EmbeddedTable = "DocsSection" | "RecordFileChunk" | "SearchCatalogEntry" | "WikiPageSection";

const answers = new Map<EmbeddedTable, Promise<boolean>>();

function embeddingColumnSql(table: EmbeddedTable): Prisma.Sql {
  return Prisma.sql`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = ${table} AND column_name = 'embedding'
    ) AS "available"
  `;
}

export function semanticIndexAvailable(
  database: Pick<Prisma.TransactionClient, "$queryRaw">,
  table: EmbeddedTable,
): Promise<boolean> {
  const known = answers.get(table);
  if (known) return known;

  const answer = database
    .$queryRaw<Array<{ available: boolean }>>(embeddingColumnSql(table))
    .then((rows) => rows[0]?.available === true)
    .catch((error: unknown) => {
      answers.delete(table);
      throw error;
    });
  answers.set(table, answer);
  return answer;
}
