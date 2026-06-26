create table if not exists memory_documents (
  id uuid primary key,
  owner_id text not null default 'cosmicq_founder',
  memory_type text not null,
  title text not null,
  slug text not null unique,
  main_text text not null,
  status text not null default 'active',
  raw_metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_memory_documents_slug_unique on memory_documents (slug);
create index if not exists idx_memory_documents_owner_id on memory_documents (owner_id);
create index if not exists idx_memory_documents_memory_type on memory_documents (memory_type);
create index if not exists idx_memory_documents_status on memory_documents (status);

drop trigger if exists memory_documents_set_updated_at on memory_documents;
create trigger memory_documents_set_updated_at
before update on memory_documents
for each row execute function set_updated_at();

create table if not exists memory_document_versions (
  id uuid primary key,
  memory_document_id uuid not null references memory_documents(id) on delete cascade,
  version_number integer not null,
  main_text text not null,
  change_summary text,
  source_conversation_id uuid,
  source_message_ids uuid[] not null default array[]::uuid[],
  created_at timestamptz not null default now()
);

create index if not exists idx_memory_document_versions_document_id on memory_document_versions (memory_document_id);
create unique index if not exists idx_memory_document_versions_document_version_unique on memory_document_versions (memory_document_id, version_number);
create index if not exists idx_memory_document_versions_source_conversation_id on memory_document_versions (source_conversation_id);

create table if not exists memory_update_logs (
  id uuid primary key,
  conversation_id uuid,
  status text not null,
  memory_types_considered text[] not null default array[]::text[],
  memory_types_updated text[] not null default array[]::text[],
  update_summary text,
  error_message text,
  raw_model_output text,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_memory_update_logs_conversation_id on memory_update_logs (conversation_id);
create index if not exists idx_memory_update_logs_status on memory_update_logs (status);
create index if not exists idx_memory_update_logs_created_at on memory_update_logs (created_at);
