# IoT Forecast Dashboard

Next.js dashboard for humidity + temperature with Arduino ingest and Supabase persistence.

## Environment Variables

Create `.env`:

```bash
SUPABASE_URL=your_supabase_project_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
ARDUINO_INGEST_TOKEN=your_shared_secret_token
```

`ARDUINO_INGEST_TOKEN` is optional but recommended. If set, Arduino must send the same value in `x-ingest-token` header.

This repo ignores `.env` via `.gitignore`, so it stays local on your machine.

## Supabase SQL Setup

Run these files in order in Supabase SQL editor:

1. `sql/001_sensor_readings.sql`
2. `sql/002_sensor_readings_rls.sql`

## API Routes

### `POST /api/readings`

Example payload:

```json
{
  "humidity": 47.8,
  "temperatureC": 27.3,
  "source": "arduino-uno-r4",
  "deviceId": "uno-r4-01"
}
```

Headers:

- `Content-Type: application/json`
- `x-ingest-token: <ARDUINO_INGEST_TOKEN>` (if configured)

### `GET /api/readings?limit=30`

Returns latest readings for dashboard refresh.

## Arduino

Update `humidity.ino` placeholders before upload:

- `WIFI_SSID`
- `WIFI_PASSWORD`
- `API_HOST`
- `API_PORT` (use `443` for cloud HTTPS)
- `INGEST_TOKEN`
