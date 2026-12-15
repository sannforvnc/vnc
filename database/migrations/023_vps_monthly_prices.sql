-- Set the owner's original six prices to 30-day billing. Preserve edited plans.
update vps_plans p set unit = 'month'
from (values
  ('1 GB · 1 vCPU', 1024, 1, 5000),
  ('2 GB · 1 vCPU', 2048, 1, 6000),
  ('4 GB · 2 vCPU', 4096, 2, 7000),
  ('8 GB · 4 vCPU', 8192, 4, 8000),
  ('16 GB · 4 vCPU', 16384, 4, 10000),
  ('32 GB · 8 vCPU', 32768, 8, 15000)
) as original(name, ram_mb, vcpu, price)
where p.name = original.name and p.ram_mb = original.ram_mb
  and p.vcpu = original.vcpu and p.price = original.price;
