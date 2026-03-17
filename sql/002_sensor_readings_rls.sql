alter table public.sensor_readings enable row level security;

-- Read access for logged-in app users.
drop policy if exists "sensor_readings_select_authenticated" on public.sensor_readings;
create policy "sensor_readings_select_authenticated"
  on public.sensor_readings
  for select
  to authenticated
  using (true);

-- Ingestion writes are expected via Next.js server using service-role key.
-- If you need direct client writes, add a stricter insert policy instead of opening this table broadly.
