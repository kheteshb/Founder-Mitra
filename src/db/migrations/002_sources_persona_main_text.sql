create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create table if not exists sources (
  id uuid primary key,
  persona_id text not null default 'sama',
  title text not null,
  url text,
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
  main_text text,
  raw_metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table sources add column if not exists persona_id text not null default 'sama';
alter table sources add column if not exists source_name text;
alter table sources add column if not exists author_or_host text;
alter table sources add column if not exists published_at timestamptz;
alter table sources add column if not exists source_type text;
alter table sources add column if not exists primary_or_secondary text;
alter table sources add column if not exists transcript_available boolean not null default false;
alter table sources add column if not exists transcript_url text;
alter table sources add column if not exists video_audio_url text;
alter table sources add column if not exists approximate_length text;
alter table sources add column if not exists topic_tags text[] not null default array[]::text[];
alter table sources add column if not exists relevance_score integer;
alter table sources add column if not exists include_in_corpus text not null default 'maybe';
alter table sources add column if not exists inclusion_reason text;
alter table sources add column if not exists main_text text;
alter table sources add column if not exists raw_metadata_json jsonb not null default '{}'::jsonb;
alter table sources add column if not exists created_at timestamptz not null default now();
alter table sources add column if not exists updated_at timestamptz not null default now();

alter table sources alter column url drop not null;
alter table sources alter column persona_id set default 'sama';
alter table sources alter column transcript_available set default false;
alter table sources alter column topic_tags set default array[]::text[];
alter table sources alter column include_in_corpus set default 'maybe';
alter table sources alter column raw_metadata_json set default '{}'::jsonb;
alter table sources alter column created_at set default now();
alter table sources alter column updated_at set default now();

do $$
declare
  index_record record;
begin
  for index_record in
    select schemaname, indexname
    from pg_indexes
    where tablename = 'sources'
      and indexdef ilike '%processing_status%'
  loop
    execute format('drop index if exists %I.%I', index_record.schemaname, index_record.indexname);
  end loop;
end $$;

alter table sources drop column if exists processing_status;

drop index if exists idx_sources_url_unique;
create unique index if not exists idx_sources_url_unique on sources (url) where url is not null;
create index if not exists idx_sources_persona_id on sources (persona_id);
create index if not exists idx_sources_source_type on sources (source_type);
create index if not exists idx_sources_primary_or_secondary on sources (primary_or_secondary);
create index if not exists idx_sources_topic_tags on sources using gin (topic_tags);

drop trigger if exists sources_set_updated_at on sources;
create trigger sources_set_updated_at
before update on sources
for each row execute function set_updated_at();
