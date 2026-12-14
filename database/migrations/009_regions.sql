create table emulator_regions (
  id uuid primary key,
  name text not null unique,
  max_instances integer not null check (max_instances between 1 and 100),
  invite_hash text,
  invite_expires timestamptz,
  worker_hash text,
  detected_location text,
  detected_ip inet
);
alter table emulator_instances add column region_id uuid references emulator_regions(id);
create index emulator_instances_active_region on emulator_instances(region_id) where ended is null;
