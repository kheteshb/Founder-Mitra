import { randomUUID } from "node:crypto";

import { type JsonObject, type Queryable } from "./types";

export interface Conversation {
  id: string;
  title: string | null;
  metadataJson: JsonObject;
  createdAt: Date;
  updatedAt: Date;
}

export interface Message {
  id: string;
  conversationId: string;
  role: string;
  content: string;
  metadataJson: JsonObject;
  createdAt: Date;
}

export interface CreateConversationInput {
  title?: string | null;
  metadataJson?: JsonObject;
}

export interface AddMessageInput {
  conversationId: string;
  role: string;
  content: string;
  metadataJson?: JsonObject;
}

interface ConversationRow {
  id: string;
  title: string | null;
  metadata_json: JsonObject;
  created_at: Date;
  updated_at: Date;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: string;
  content: string;
  metadata_json: JsonObject;
  created_at: Date;
}

const CONVERSATION_COLUMNS = "id, title, metadata_json, created_at, updated_at";
const MESSAGE_COLUMNS = "id, conversation_id, role, content, metadata_json, created_at";

export async function createConversation(db: Queryable, input: CreateConversationInput = {}): Promise<Conversation> {
  const result = await db.query<ConversationRow>(
    `
      insert into conversations (id, title, metadata_json)
      values ($1, $2, $3)
      returning ${CONVERSATION_COLUMNS}
    `,
    [randomUUID(), input.title ?? null, input.metadataJson ?? {}]
  );

  return mapConversationRow(result.rows[0]);
}

export async function getConversation(db: Queryable, id: string): Promise<Conversation | null> {
  const result = await db.query<ConversationRow>(
    `select ${CONVERSATION_COLUMNS} from conversations where id = $1`,
    [id]
  );
  return result.rows[0] ? mapConversationRow(result.rows[0]) : null;
}

export async function addMessage(db: Queryable, input: AddMessageInput): Promise<Message> {
  const result = await db.query<MessageRow>(
    `
      insert into messages (id, conversation_id, role, content, metadata_json)
      values ($1, $2, $3, $4, $5)
      returning ${MESSAGE_COLUMNS}
    `,
    [randomUUID(), input.conversationId, input.role, input.content, input.metadataJson ?? {}]
  );

  return mapMessageRow(result.rows[0]);
}

export async function listMessagesForConversation(db: Queryable, conversationId: string): Promise<Message[]> {
  const result = await db.query<MessageRow>(
    `select ${MESSAGE_COLUMNS} from messages where conversation_id = $1 order by created_at asc, id asc`,
    [conversationId]
  );
  return result.rows.map(mapMessageRow);
}

export async function updateMessageMetadata(
  db: Queryable,
  messageId: string,
  metadataJson: JsonObject
): Promise<Message | null> {
  const result = await db.query<MessageRow>(
    `
      update messages
      set metadata_json = $2
      where id = $1
      returning ${MESSAGE_COLUMNS}
    `,
    [messageId, metadataJson]
  );

  return result.rows[0] ? mapMessageRow(result.rows[0]) : null;
}

export async function listLatestConversations(db: Queryable, limit = 5): Promise<Array<Conversation & {
  messageCount: number;
  lastMessagePreview: string | null;
}>> {
  const result = await db.query<ConversationRow & {
    message_count: string;
    last_message_preview: string | null;
  }>(
    `
      select
        c.id,
        c.title,
        c.metadata_json,
        c.created_at,
        c.updated_at,
        count(m.id)::text as message_count,
        left((array_agg(m.content order by m.created_at desc, m.id desc))[1], 160) as last_message_preview
      from conversations c
      left join messages m on m.conversation_id = c.id
      group by c.id
      order by c.updated_at desc, c.created_at desc
      limit $1
    `,
    [limit]
  );

  return result.rows.map((row) => ({
    ...mapConversationRow(row),
    messageCount: Number(row.message_count),
    lastMessagePreview: row.last_message_preview
  }));
}

export async function listRecentProactiveMessages(
  db: Queryable,
  eventType: string,
  since: Date
): Promise<Message[]> {
  const result = await db.query<MessageRow>(
    `
      select ${MESSAGE_COLUMNS}
      from messages
      where role = 'assistant'
        and metadata_json->>'proactive' = 'true'
        and metadata_json->>'event_type' = $1
        and created_at >= $2
      order by created_at desc, id desc
    `,
    [eventType, since]
  );

  return result.rows.map(mapMessageRow);
}

function mapConversationRow(row: ConversationRow | undefined): Conversation {
  if (!row) {
    throw new Error("Expected conversation row.");
  }

  return {
    id: row.id,
    title: row.title,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapMessageRow(row: MessageRow | undefined): Message {
  if (!row) {
    throw new Error("Expected message row.");
  }

  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    metadataJson: row.metadata_json,
    createdAt: row.created_at
  };
}
