create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create table if not exists sources (
  id uuid primary key,
  title text not null,
  url text not null,
  source_name text,
  author_or_host text,
  published_at timestamptz,
  source_type text,
  primary_or_secondary text,
  transcript_available boolean not null default false,
  transcript_url text,
  video_audio_url text,
  approximate_length text,
  topic_tags text[] not null default array[]::text[],
  relevance_score integer,
  include_in_corpus text not null default 'maybe',
  inclusion_reason text,
  raw_metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_sources_url_unique on sources (url);
create index if not exists idx_sources_source_type on sources (source_type);
create index if not exists idx_sources_primary_or_secondary on sources (primary_or_secondary);
create index if not exists idx_sources_topic_tags on sources using gin (topic_tags);

drop trigger if exists sources_set_updated_at on sources;
create trigger sources_set_updated_at
before update on sources
for each row execute function set_updated_at();

create table if not exists source_documents (
  id uuid primary key,
  source_id uuid not null references sources(id) on delete cascade,
  content_type text not null,
  raw_text text,
  cleaned_text text,
  status text not null default 'raw',
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_source_documents_source_id on source_documents (source_id);
create index if not exists idx_source_documents_content_type on source_documents (content_type);
create index if not exists idx_source_documents_status on source_documents (status);

drop trigger if exists source_documents_set_updated_at on source_documents;
create trigger source_documents_set_updated_at
before update on source_documents
for each row execute function set_updated_at();

create table if not exists document_chunks (
  id uuid primary key,
  source_document_id uuid not null references source_documents(id) on delete cascade,
  chunk_index integer not null,
  text text not null,
  token_count_estimate integer,
  embedding_model text,
  embedding_json jsonb,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_document_chunks_source_document_id on document_chunks (source_document_id);
create unique index if not exists idx_document_chunks_document_index_unique on document_chunks (source_document_id, chunk_index);

create table if not exists persona_files (
  id uuid primary key,
  slug text not null,
  title text not null,
  category text not null,
  content_markdown text not null,
  is_foundational boolean not null default false,
  confidence_score numeric,
  source_ids uuid[] not null default array[]::uuid[],
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_persona_files_slug_unique on persona_files (slug);
create index if not exists idx_persona_files_category on persona_files (category);
create index if not exists idx_persona_files_is_foundational on persona_files (is_foundational);

drop trigger if exists persona_files_set_updated_at on persona_files;
create trigger persona_files_set_updated_at
before update on persona_files
for each row execute function set_updated_at();

create table if not exists user_memory (
  id uuid primary key,
  memory_type text not null,
  title text not null,
  content text not null,
  importance_score integer not null default 5,
  confidence_score numeric,
  status text not null default 'active',
  source_conversation_id uuid,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_memory_memory_type on user_memory (memory_type);
create index if not exists idx_user_memory_status on user_memory (status);
create index if not exists idx_user_memory_importance_score on user_memory (importance_score);

drop trigger if exists user_memory_set_updated_at on user_memory;
create trigger user_memory_set_updated_at
before update on user_memory
for each row execute function set_updated_at();

create table if not exists conversations (
  id uuid primary key,
  title text,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists conversations_set_updated_at on conversations;
create trigger conversations_set_updated_at
before update on conversations
for each row execute function set_updated_at();

create table if not exists messages (
  id uuid primary key,
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null,
  content text not null,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation_id on messages (conversation_id);
create index if not exists idx_messages_role on messages (role);
create index if not exists idx_messages_created_at on messages (created_at);

create table if not exists commitments (
  id uuid primary key,
  title text not null,
  description text,
  status text not null default 'open',
  due_at timestamptz,
  created_from_message_id uuid references messages(id),
  completed_at timestamptz,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_commitments_status on commitments (status);
create index if not exists idx_commitments_due_at on commitments (due_at);

drop trigger if exists commitments_set_updated_at on commitments;
create trigger commitments_set_updated_at
before update on commitments
for each row execute function set_updated_at();

create table if not exists decisions (
  id uuid primary key,
  title text not null,
  context text,
  decision text not null,
  reasoning text,
  sama_advice text,
  outcome text,
  status text not null default 'open',
  created_from_message_id uuid references messages(id),
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_decisions_status on decisions (status);
create index if not exists idx_decisions_created_at on decisions (created_at);

drop trigger if exists decisions_set_updated_at on decisions;
create trigger decisions_set_updated_at
before update on decisions
for each row execute function set_updated_at();
