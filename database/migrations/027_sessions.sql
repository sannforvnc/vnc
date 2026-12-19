alter table tokens add column absolute_end timestamptz;
create table rental_periods(
 uid int references subscriptions(uid) on delete cascade,
 starts timestamptz not null, ends timestamptz not null check(ends>starts),
 slots int not null, afk_slots int not null, name text not null,
 primary key(uid,starts)
);
create view current_rental as
 select s.uid,s.expires,coalesce(p.slots,s.slots) slots,
 coalesce(p.afk_slots,s.afk_slots) afk_slots,
 case when (p.slots,p.afk_slots) is distinct from (s.slots,s.afk_slots) then coalesce(p.name,s.name) else s.name end name,
 p.ends period_end from subscriptions s left join lateral (
 select * from rental_periods where uid=s.uid and starts<=now() and ends>now() order by starts desc limit 1
 ) p on true;
create table rental_vouchers(
 digest text primary key, plan jsonb not null, aid int not null references admins,
 expires timestamptz not null default now()+interval '7 days',
 redeemed_by int references users, redeemed_at timestamptz
);
alter table users add column home_layout jsonb;
