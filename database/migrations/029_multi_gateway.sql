-- UUID strings and payreq_ references have disjoint namespaces. Keep UNIQUE.
alter table invoices
  alter column provider type text using provider::text,
  add column gateway text not null default 'zetapay' check (gateway in ('zetapay','fintar')),
  add column method text not null default 'qris_v1',
  add column payment jsonb,
  add column livemode boolean,
  add column fee integer,
  add column net integer,
  add column fee_bearer text check (fee_bearer in ('customer','merchant')),
  add column webhook_due text,
  add constraint invoice_method check (
    (gateway='zetapay' and method='qris_v1') or
    (gateway='fintar' and method in ('qris_v2','va_bri','va_bni','va_mandiri','va_permata','va_cimb','va_danamon','va_maybank') and livemode is not null and fee_bearer is not null)
  );

-- Immutable retry payload contains customer contact information, never returned by /me.
create table fintar_creates (
  invoice uuid primary key references invoices on delete cascade,
  body jsonb not null, minimum integer not null, maximum integer not null
);
create index fintar_final_checks on invoices(payment_poll_attempt_at,created)
  where gateway='fintar' and status in ('FAILED','EXPIRED');
