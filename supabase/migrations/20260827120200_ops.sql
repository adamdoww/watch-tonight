-- Operational tables: sync bookkeeping and AI spend. Service-role only; never client-readable.

create table sync_run (
  id                     bigserial primary key,
  country_code           char(2)     not null,
  kind                   text        not null,   -- 'populate' | 'changes'
  status                 text        not null,   -- 'running' | 'success' | 'failed'
  started_at             timestamptz not null default now(),
  finished_at            timestamptz,
  requests_made          int         not null default 0,
  movies_upserted        int         not null default 0,
  availability_upserted  int         not null default 0,
  availability_deleted   int         not null default 0,
  next_cursor            text,                   -- resume point for an interrupted populate
  error                  text
);

-- The nightly /changes job reads the last success here to build its `from` timestamp.
create index sync_run_last_success_idx on sync_run (country_code, kind, finished_at desc)
  where status = 'success';

create table ai_usage (
  id                  bigserial primary key,
  user_id             uuid references profile(id) on delete set null,
  quiz_session_id     uuid references quiz_session(id) on delete set null,
  model               text        not null,
  input_tokens        int         not null,
  cached_input_tokens int         not null default 0,
  output_tokens       int         not null,
  cost_usd            numeric(10, 6) not null,
  created_at          timestamptz not null default now()
);

create index ai_usage_created_idx on ai_usage (created_at desc);
