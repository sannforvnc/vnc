-- Dedicated Rust databases only. Preserve historical transactions and credentials.
begin;
do $$
begin
  if current_database() not like 'zeta\_rust\_test\_%' and current_database()<>'zeta_rust_site' then
    raise exception 'Not a Rust database';
  end if;
  if to_regclass('public.factors') is not null then
    if not exists(select from factors) then drop table factors; end if;
  end if;
  if to_regclass('public.starter_catalog_imports') is not null then
    if not exists(select from starter_catalog_imports) then drop table starter_catalog_imports; end if;
  end if;
end $$;
alter table invoices alter column gateway set default 'fintar', alter column method drop default;
do $$
begin
  if not exists(select from pg_constraint where conrelid='invoices'::regclass and conname='rust_fintar_only') then
    alter table invoices add constraint rust_fintar_only check(gateway='fintar' and method<>'qris_v1') not valid;
  end if;
end $$;
commit;
