create table if not exists persona_files (
  id uuid primary key,
  persona_id text not null default 'sama',
  title text not null,
  slug text not null,
  category text,
  main_text text not null,
  is_foundational boolean not null default false,
  source_type text not null default 'generated_persona_md',
  raw_metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table persona_files add column if not exists persona_id text not null default 'sama';
alter table persona_files add column if not exists main_text text;
alter table persona_files add column if not exists source_type text not null default 'generated_persona_md';
alter table persona_files add column if not exists raw_metadata_json jsonb not null default '{}'::jsonb;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_name = 'persona_files'
      and column_name = 'content_markdown'
  ) then
    execute 'update persona_files set main_text = content_markdown where main_text is null';
  end if;
end;
$$;

update persona_files
set main_text = ''
where main_text is null;

alter table persona_files alter column main_text set not null;
alter table persona_files alter column persona_id set default 'sama';
alter table persona_files alter column source_type set default 'generated_persona_md';
alter table persona_files alter column raw_metadata_json set default '{}'::jsonb;

create unique index if not exists idx_persona_files_slug_unique on persona_files (slug);
create index if not exists idx_persona_files_persona_id on persona_files (persona_id);
create index if not exists idx_persona_files_category on persona_files (category);
create index if not exists idx_persona_files_is_foundational on persona_files (is_foundational);

drop trigger if exists persona_files_set_updated_at on persona_files;
create trigger persona_files_set_updated_at
before update on persona_files
for each row execute function set_updated_at();
