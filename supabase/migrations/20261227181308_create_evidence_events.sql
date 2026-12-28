create table public.evidence_events (
  id uuid primary key default gen_random_uuid(),
  persona text not null check (persona in ('genuine', 'padded', 'scripted')),
  event_type text not null check (event_type in ('task_completed', 'workflow_built', 'bug_resolved', 'artifact_produced')),
  title text not null check (char_length(title) between 1 and 200),
  description text not null check (char_length(description) between 1 and 4000),
  timestamp timestamptz not null,
  duration_minutes integer not null check (duration_minutes > 0),
  source text not null check (source in ('synthetic', 'rings')),
  evidence_reference text not null check (char_length(evidence_reference) between 1 and 2048)
);

create index evidence_events_timestamp_id_idx
  on public.evidence_events (timestamp desc, id desc);
