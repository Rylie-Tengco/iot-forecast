import { type NextRequest, NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";

type ReadingRow = {
  id: string;
  humidity: number;
  temperature_c: number;
  source: string;
  device_id: string | null;
  recorded_at: string;
};

type ReadingInsert = {
  humidity: number;
  temperature_c: number;
  source: string;
  device_id: string | null;
  recorded_at: string;
  metadata: Record<string, unknown>;
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function parseNumber(value: unknown, field: string): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  throw new Error(`Invalid ${field}`);
}

function parseOptionalString(value: unknown): string | null {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }

  return null;
}

function parseRecordedAt(value: unknown): string {
  if (typeof value !== "string") {
    return new Date().toISOString();
  }

  const asDate = new Date(value);
  if (Number.isNaN(asDate.getTime())) {
    return new Date().toISOString();
  }

  return asDate.toISOString();
}

function parseLimit(value: string | null): number {
  if (!value) return 30;
  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 30;
  }

  return clamp(parsed, 1, 200);
}

function toApiReading(row: ReadingRow) {
  return {
    id: row.id,
    humidity: row.humidity,
    temperatureC: row.temperature_c,
    source: row.source,
    deviceId: row.device_id,
    recordedAt: row.recorded_at,
  };
}

function hasValidIngestToken(request: NextRequest): boolean {
  const expected = process.env.ARDUINO_INGEST_TOKEN;

  if (!expected) {
    return true;
  }

  const provided = request.headers.get("x-ingest-token");
  return provided === expected;
}

async function parseInsertFromRequest(request: NextRequest): Promise<ReadingInsert> {
  const body = (await request.json()) as Record<string, unknown>;

  const humidity = clamp(parseNumber(body.humidity, "humidity"), 0, 100);

  const rawTemperature = body.temperatureC ?? body.temperature_c ?? body.temperature;
  const temperatureC = clamp(parseNumber(rawTemperature, "temperatureC"), -40, 125);

  const sourceValue = parseOptionalString(body.source);
  const source = sourceValue ?? "arduino";

  const metadataValue = body.metadata;
  const metadata =
    metadataValue && typeof metadataValue === "object" && !Array.isArray(metadataValue)
      ? (metadataValue as Record<string, unknown>)
      : {};

  return {
    humidity,
    temperature_c: temperatureC,
    source,
    device_id: parseOptionalString(body.deviceId ?? body.device_id),
    recorded_at: parseRecordedAt(body.recordedAt ?? body.recorded_at),
    metadata,
  };
}

export async function GET(request: NextRequest) {
  try {
    const supabase = createSupabaseAdminClient();
    const limit = parseLimit(request.nextUrl.searchParams.get("limit"));

    const { data, error } = await supabase
      .from("sensor_readings")
      .select("id,humidity,temperature_c,source,device_id,recorded_at")
      .order("recorded_at", { ascending: false })
      .limit(limit);

    if (error) {
      return NextResponse.json({ error: "Failed to load readings." }, { status: 500 });
    }

    const rows = (data ?? []) as ReadingRow[];
    return NextResponse.json({ readings: rows.map(toApiReading) }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected server error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  if (!hasValidIngestToken(request)) {
    return NextResponse.json({ error: "Unauthorized ingest token." }, { status: 401 });
  }

  try {
    const supabase = createSupabaseAdminClient();
    const insertPayload = await parseInsertFromRequest(request);

    const { data, error } = await supabase
      .from("sensor_readings")
      .insert(insertPayload)
      .select("id,humidity,temperature_c,source,device_id,recorded_at")
      .single();

    if (error || !data) {
      return NextResponse.json({ error: "Failed to save reading." }, { status: 500 });
    }

    return NextResponse.json({ reading: toApiReading(data as ReadingRow) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid payload.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
