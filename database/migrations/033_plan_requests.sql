create table plan_requests(
  nonce text primary key,
  aid integer not null references admins,
  created timestamptz not null default now()
);
