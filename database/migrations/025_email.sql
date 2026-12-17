alter table users add email_verified_at timestamptz, add google_sub text unique,
  alter column hash drop not null, add legacy_email boolean not null default true;
alter table users alter column legacy_email set default false;
alter table tokens add session_id uuid unique default gen_random_uuid();
-- Legacy Telegram reset codes are never read by the new application.
create table email_settings (
 id int primary key check(id=1), api_key jsonb,
 deadline timestamptz not null default now()+interval '30 days',
 announcement text, announced timestamptz
);
insert into email_settings(id) values (1);
create table email_codes (
 id uuid primary key, uid int references users on delete cascade, email text not null,
 purpose text not null check(purpose in ('verify','reset','login')),
 scope text not null, code_hash text not null, attempts int not null default 0,
 expires timestamptz not null, used_at timestamptz, created timestamptz default now(), ip_hash text not null
);
create index email_recent on email_codes(email, created desc);
create table email_prefs(uid int primary key references users on delete cascade,
 lang text default 'id', reminders boolean default true, receipts boolean default true,
 announcements boolean default true, servers boolean default true);
create table email_suppressions(email text primary key, reason text not null, created timestamptz default now());
create table email_queue (
 id bigserial primary key, uid int references users on delete cascade,
 email text not null, kind text not null, detail text default '', dedup text unique,
 code_id uuid references email_codes on delete cascade, priority int default 1,
 created timestamptz default now(), due timestamptz default now(), tries int default 0,
 status text default 'pending', email_id text, sent_at timestamptz
);
create index email_pending on email_queue(priority,due) where status='pending';
create table mail_usage(attempt timestamptz default now());
create function queue_receipt() returns trigger language plpgsql as $$
declare recipient int; item text; amount text;
begin
 if tg_table_name='invoices' then
   recipient:=new.uid; item:='receipt'; amount:=new.total;
 elsif tg_table_name='wallet_entries' then
   recipient:=new.uid; item:='receipt'; amount:=-new.amount;
 else
   select uid into recipient from vps_orders where id=new.id; item:='vps';
 end if;
 insert into email_queue(uid,email,kind,detail,dedup)
 select id,email,item,concat('#',new.id,case when amount is not null then ' · Rp '||amount end),tg_table_name||':'||new.id from users
 where id=recipient and email_verified_at is not null on conflict do nothing;
 return new;
end $$;
create trigger invoice_mail after update on invoices for each row when (new.status='PAID' and old.status is distinct from new.status) execute function queue_receipt();
create trigger wallet_mail after insert on wallet_entries for each row when (new.amount<0 and new.invoice is null) execute function queue_receipt();
create trigger vps_mail after update on vps_instances for each row when (new.ready is not null and old.ready is null) execute function queue_receipt();
