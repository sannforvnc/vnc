-- Separate attempts from successful checks so temporary failures remain retryable.
alter table invoices add column payment_poll_attempt_at timestamptz;
alter table invoices add column payment_poll_verified_at timestamptz;
create index invoices_payment_poll_queue on invoices (payment_poll_attempt_at asc nulls first, created) where status in ('CREATING', 'UNKNOWN', 'PENDING', 'EXPIRED');
