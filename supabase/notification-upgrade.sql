-- Existing records remain intact. No client access is granted.
alter table public.sln_requests
 add column if not exists customer_id uuid,
 add column if not exists verified_email text,
 add column if not exists notification_status text not null default 'pending' check (notification_status in ('pending','sending','sent','failed','not_configured','not_applicable')),
 add column if not exists notification_attempted_at timestamptz,
 add column if not exists notified_at timestamptz;
update public.sln_requests set notification_status='not_applicable' where kind='purchase' and notification_status='pending';
create index if not exists sln_requests_notification on public.sln_requests(notification_status,created_at) where kind<>'purchase';
