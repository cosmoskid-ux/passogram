-- Passogram Thoughts remain visible for 25 hours from creation.
-- Update the database default so every account receives the same lifetime.
alter table public.thoughts
  alter column expires_at set default (now() + interval '25 hours');

-- Extend currently stored default-24-hour Thoughts to the new 25-hour window.
update public.thoughts
set expires_at = created_at + interval '25 hours'
where expires_at = created_at + interval '24 hours';
