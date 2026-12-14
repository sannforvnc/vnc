alter table games add column template_profile text not null
  default 'Generic MIDP 2.0' references emulator_profiles(name);
