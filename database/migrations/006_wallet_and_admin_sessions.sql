alter table users add column balance numeric(20,0) not null default 0 check (balance >= 0);
alter table invoices add column kind text not null default 'package'
  check (kind in ('package','topup'));
create table wallet_entries (
  id uuid primary key,
  uid integer not null references users,
  kind text not null,
  amount numeric(20,0) not null,
  balance_after numeric(20,0) not null check (balance_after >= 0),
  invoice uuid unique references invoices,
  pid integer references packages,
  aid integer references admins,
  note text not null,
  created timestamptz not null default now(),
  check (
    (kind='topup' and amount>0 and invoice is not null and pid is null and aid is null)
    or (kind='purchase' and amount<0 and invoice is null and pid is not null and aid is null)
    or (kind='credit' and amount>0 and invoice is null and pid is null and aid is not null)
  )
);
create index wallet_entries_history on wallet_entries(uid,created desc,id);
alter table emulator_instances
  add column created_by_admin integer references admins,
  add column admin_owner integer references admins,
  add constraint emulator_instance_owner check (num_nonnulls(uid,admin_owner)=1),
  add constraint emulator_admin_owner check (admin_owner is null or created_by_admin is not distinct from admin_owner);
