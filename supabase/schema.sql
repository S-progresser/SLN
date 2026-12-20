-- Applied to the dedicated SLN Agro project through Supabase migrations.
-- Run on a fresh project only if reproducing the backend.
create table public.sln_requests (
 id text primary key,
 kind text not null check (kind in ('retail','trade','supplier','contact','purchase')),
 name text not null check (char_length(name) between 1 and 120),
 contact text not null check (char_length(contact) between 5 and 160),
 company text not null default '',
 details jsonb not null,
 amount bigint not null default 0 check (amount>=0),
 status text not null default 'New' check (status in ('New','Reviewing','Quoted','Approved','In progress','Completed','Closed','Declined')),
 notes text not null default '',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index sln_requests_created on public.sln_requests (created_at desc);
create index sln_requests_kind_status on public.sln_requests (kind,status);
create table public.sln_owner (email_sha256 text primary key check (length(email_sha256)=64));
create table public.sln_rate_limits (bucket text not null, minute_bucket bigint not null, hits integer not null default 1, primary key(bucket,minute_bucket));
alter table public.sln_requests enable row level security;
alter table public.sln_owner enable row level security;
alter table public.sln_rate_limits enable row level security;
revoke all on public.sln_requests,public.sln_owner,public.sln_rate_limits from anon,authenticated;
grant select,insert,update,delete on public.sln_requests,public.sln_owner,public.sln_rate_limits to service_role;
create function public.sln_consume_rate_limit(p_bucket text,p_minute bigint)
returns integer language sql security invoker set search_path='' as $$
insert into public.sln_rate_limits(bucket,minute_bucket,hits) values(p_bucket,p_minute,1)
on conflict(bucket,minute_bucket) do update set hits=public.sln_rate_limits.hits+1 returning hits
$$;
revoke all on function public.sln_consume_rate_limit(text,bigint) from public,anon,authenticated;
grant execute on function public.sln_consume_rate_limit(text,bigint) to service_role;
-- Owner email hash is provisioned separately; never place actual owner email or private service key in this repository.
-- Existing records remain intact. No client access is granted.
alter table public.sln_requests
 add column if not exists customer_id uuid,
 add column if not exists verified_email text,
 add column if not exists notification_status text not null default 'pending' check (notification_status in ('pending','sending','sent','failed','not_configured','not_applicable')),
 add column if not exists notification_attempted_at timestamptz,
 add column if not exists notified_at timestamptz;
update public.sln_requests set notification_status='not_applicable' where kind='purchase' and notification_status='pending';
create index if not exists sln_requests_notification on public.sln_requests(notification_status,created_at) where kind<>'purchase';
