-- Original language, so language becomes a stored property rather than something we
-- have to re-derive. The Streaming Availability API's show payload has no language
-- field at all — the only way to know a film's language is which
-- `show_original_language` search returned it, so populate records it at write time.
alter table movie add column original_language char(2);

create index movie_language_idx on movie (original_language);

-- Populate walks one language at a time, so a resumable checkpoint needs both.
alter table sync_run add column next_language text;
