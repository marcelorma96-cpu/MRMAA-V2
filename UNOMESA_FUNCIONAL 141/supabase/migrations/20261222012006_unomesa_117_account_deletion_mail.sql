-- UnoMesa 117. No email address or token is copied into the queue. Only
-- verified application routes can record requests or notify staff.
-- Run as one transaction. Deleting a request never deletes an Auth user.
set local lock_timeout = '4s';
set local statement_timeout = '20s';

create table public.v2_account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  language text not null check (language in ('en','es')),
  requested_at timestamptz not null default now(),
  closed_at timestamptz,
  notified_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now()
);
alter table public.v2_account_deletion_requests enable row level security;
revoke all on table public.v2_account_deletion_requests from public, anon, authenticated, service_role;
grant select, insert, update on table public.v2_account_deletion_requests to service_role;

create unique index v2_one_open_deletion_request
  on public.v2_account_deletion_requests (user_id) where closed_at is null;
create index v2_pending_deletion_mail
  on public.v2_account_deletion_requests (next_attempt_at, id)
  where user_id is not null and closed_at is null and notified_at is null;

-- Same account, same reference even across devices. Do not reset a pending
-- delivery or its retry time when a client resubmits after losing a response.
create function public.v2_record_deletion_request(p_user_id uuid, p_language text)
returns uuid language sql volatile strict security invoker set search_path = ''
as $$
  insert into public.v2_account_deletion_requests (user_id, language)
  values (p_user_id, p_language)
  on conflict (user_id) where closed_at is null do update
    set user_id = excluded.user_id
  returning id;
$$;
revoke all on function public.v2_record_deletion_request(uuid,text) from public, anon, authenticated;
grant execute on function public.v2_record_deletion_request(uuid,text) to service_role;

-- Atomically reserve one due notification. The retry time doubles as a lease
-- longer than the worker lifetime, including when the process dies mid-send.
create function public.v2_claim_deletion_mail()
returns table (id uuid, user_id uuid, language text, requested_at timestamptz, attempts integer)
language sql volatile security invoker set search_path = ''
as $$
  with candidate as (
    select r.id from public.v2_account_deletion_requests r
    where r.user_id is not null and r.closed_at is null and r.notified_at is null
      and r.next_attempt_at <= now()
    order by r.next_attempt_at, r.id
    for update skip locked limit 1
  )
  update public.v2_account_deletion_requests r
    set attempts = r.attempts + 1,
        next_attempt_at = now() + case r.attempts
          when 0 then interval '5 minutes' when 1 then interval '15 minutes'
          when 2 then interval '1 hour' else interval '6 hours' end
  from candidate c where r.id = c.id
  returning r.id, r.user_id, r.language, r.requested_at, r.attempts;
$$;
revoke all on function public.v2_claim_deletion_mail() from public, anon, authenticated;
grant execute on function public.v2_claim_deletion_mail() to service_role;

notify pgrst, 'reload schema';
