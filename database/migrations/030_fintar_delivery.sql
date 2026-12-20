alter table payment_webhooks
  add column event_type text,
  add column livemode boolean,
  add column outcome text,
  add column checked_at timestamptz;
