create extension if not exists pgcrypto;

create table if not exists public.sensor_readings (
  id uuid primary key default gen_random_uuid(),
  humidity double precision not null check (humidity >= 0 and humidity <= 100),
  temperature_c double precision not null check (temperature_c >= -40 and temperature_c <= 125),
  source text not null default 'arduino',
  device_id text,
  metadata jsonb not null default '{}'::jsonb,
  recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists sensor_readings_recorded_at_idx
  on public.sensor_readings (recorded_at desc);

create index if not exists sensor_readings_device_id_idx
  on public.sensor_readings (device_id);
