insert into emulator_profiles(name,width,height) values
  ('Compact 128x160',128,160),
  ('Landscape 320x240',320,240)
on conflict (name) do nothing;
