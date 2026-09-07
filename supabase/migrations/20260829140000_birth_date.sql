-- Date of birth, collected during onboarding.
--
-- Nullable on purpose: it is asked on a screen the user can close, existing accounts
-- predate it, and nothing depends on it yet. Whatever eventually uses it — an age gate,
-- or era weighting in the quiz — has to handle its absence rather than assume a value.
--
-- A column rather than user_metadata: metadata is editable by the user it belongs to,
-- so anything that might later gate access cannot live there.
alter table profile add column birth_date date;
