alter table emulator_regions add column draining boolean not null default false,
 add column gateway_host text unique, add column provision jsonb, add column provider_note text;
