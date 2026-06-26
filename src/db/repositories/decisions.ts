import { randomUUID } from "node:crypto";

import { type JsonObject, type Queryable } from "./types";

export interface Decision {
  id: string;
  title: string;
  context: string | null;
  decision: string;
  reasoning: string | null;
  samaAdvice: string | null;
  outcome: string | null;
  status: string;
  createdFromMessageId: string | null;
  metadataJson: JsonObject;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateDecisionInput {
  title: string;
  context?: string | null;
  decision: string;
  reasoning?: string | null;
  samaAdvice?: string | null;
  outcome?: string | null;
  status?: string;
  createdFromMessageId?: string | null;
  metadataJson?: JsonObject;
}

interface DecisionRow {
  id: string;
  title: string;
  context: string | null;
  decision: string;
  reasoning: string | null;
  sama_advice: string | null;
  outcome: string | null;
  status: string;
  created_from_message_id: string | null;
  metadata_json: JsonObject;
  created_at: Date;
  updated_at: Date;
}

const DECISION_COLUMNS = `
  id,
  title,
  context,
  decision,
  reasoning,
  sama_advice,
  outcome,
  status,
  created_from_message_id,
  metadata_json,
  created_at,
  updated_at
`;

export async function createDecision(db: Queryable, input: CreateDecisionInput): Promise<Decision> {
  const result = await db.query<DecisionRow>(
    `
      insert into decisions (
        id,
        title,
        context,
        decision,
        reasoning,
        sama_advice,
        outcome,
        status,
        created_from_message_id,
        metadata_json
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      returning ${DECISION_COLUMNS}
    `,
    [
      randomUUID(),
      input.title,
      input.context ?? null,
      input.decision,
      input.reasoning ?? null,
      input.samaAdvice ?? null,
      input.outcome ?? null,
      input.status ?? "open",
      input.createdFromMessageId ?? null,
      input.metadataJson ?? {}
    ]
  );

  return mapDecisionRow(result.rows[0]);
}

export async function listDecisions(db: Queryable): Promise<Decision[]> {
  const result = await db.query<DecisionRow>(
    `select ${DECISION_COLUMNS} from decisions order by created_at desc, title asc`
  );
  return result.rows.map(mapDecisionRow);
}

export async function updateDecisionStatus(db: Queryable, id: string, status: string): Promise<Decision | null> {
  const result = await db.query<DecisionRow>(
    `update decisions set status = $2 where id = $1 returning ${DECISION_COLUMNS}`,
    [id, status]
  );
  return result.rows[0] ? mapDecisionRow(result.rows[0]) : null;
}

function mapDecisionRow(row: DecisionRow | undefined): Decision {
  if (!row) {
    throw new Error("Expected decision row.");
  }

  return {
    id: row.id,
    title: row.title,
    context: row.context,
    decision: row.decision,
    reasoning: row.reasoning,
    samaAdvice: row.sama_advice,
    outcome: row.outcome,
    status: row.status,
    createdFromMessageId: row.created_from_message_id,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
