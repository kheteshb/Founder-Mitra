import { randomUUID } from "node:crypto";

import { type JsonObject, type Queryable } from "./types";

export interface Commitment {
  id: string;
  title: string;
  description: string | null;
  status: string;
  dueAt: Date | null;
  createdFromMessageId: string | null;
  completedAt: Date | null;
  metadataJson: JsonObject;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCommitmentInput {
  title: string;
  description?: string | null;
  status?: string;
  dueAt?: Date | string | null;
  createdFromMessageId?: string | null;
  completedAt?: Date | string | null;
  metadataJson?: JsonObject;
}

interface CommitmentRow {
  id: string;
  title: string;
  description: string | null;
  status: string;
  due_at: Date | null;
  created_from_message_id: string | null;
  completed_at: Date | null;
  metadata_json: JsonObject;
  created_at: Date;
  updated_at: Date;
}

const COMMITMENT_COLUMNS = `
  id,
  title,
  description,
  status,
  due_at,
  created_from_message_id,
  completed_at,
  metadata_json,
  created_at,
  updated_at
`;

export async function createCommitment(db: Queryable, input: CreateCommitmentInput): Promise<Commitment> {
  const result = await db.query<CommitmentRow>(
    `
      insert into commitments (
        id,
        title,
        description,
        status,
        due_at,
        created_from_message_id,
        completed_at,
        metadata_json
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8)
      returning ${COMMITMENT_COLUMNS}
    `,
    [
      randomUUID(),
      input.title,
      input.description ?? null,
      input.status ?? "open",
      input.dueAt ?? null,
      input.createdFromMessageId ?? null,
      input.completedAt ?? null,
      input.metadataJson ?? {}
    ]
  );

  return mapCommitmentRow(result.rows[0]);
}

export async function listOpenCommitments(db: Queryable): Promise<Commitment[]> {
  const result = await db.query<CommitmentRow>(
    `select ${COMMITMENT_COLUMNS} from commitments where status = 'open' order by due_at asc nulls last, created_at desc`
  );
  return result.rows.map(mapCommitmentRow);
}

export async function listCommitments(db: Queryable): Promise<Commitment[]> {
  const result = await db.query<CommitmentRow>(
    `select ${COMMITMENT_COLUMNS} from commitments order by due_at asc nulls last, created_at desc`
  );
  return result.rows.map(mapCommitmentRow);
}

export async function updateCommitmentStatus(
  db: Queryable,
  id: string,
  status: string
): Promise<Commitment | null> {
  const result = await db.query<CommitmentRow>(
    `update commitments set status = $2 where id = $1 returning ${COMMITMENT_COLUMNS}`,
    [id, status]
  );
  return result.rows[0] ? mapCommitmentRow(result.rows[0]) : null;
}

function mapCommitmentRow(row: CommitmentRow | undefined): Commitment {
  if (!row) {
    throw new Error("Expected commitment row.");
  }

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    dueAt: row.due_at,
    createdFromMessageId: row.created_from_message_id,
    completedAt: row.completed_at,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
