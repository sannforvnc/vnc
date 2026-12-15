alter table provider_accounts add column auto_catalog boolean not null default false;
update provider_accounts set auto_catalog=true where provider='civo' and status='active';
