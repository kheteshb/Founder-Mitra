import type { QueryResult, QueryResultRow } from "pg";

export type JsonObject = Record<string, unknown>;

export interface Queryable {
  query<T extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<T>>;
}

export interface UpdateField<TInput> {
  key: keyof TInput;
  column: string;
}

export function buildUpdateSet<TInput extends Record<string, unknown>>(
  input: Partial<TInput>,
  fields: Array<UpdateField<TInput>>,
  values: unknown[]
): string[] {
  const setClauses: string[] = [];

  for (const field of fields) {
    const value = input[field.key];

    if (value !== undefined) {
      values.push(value);
      setClauses.push(`${field.column} = $${values.length}`);
    }
  }

  return setClauses;
}

export function toNullableNumber(value: string | number | null): number | null {
  if (value === null) {
    return null;
  }

  return typeof value === "number" ? value : Number(value);
}
