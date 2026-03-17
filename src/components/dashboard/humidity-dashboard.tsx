"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";

type ReadingSource = "seed" | "api" | "arduino-uno-r4" | "dashboard";

type ReadingStatus = "Normal" | "Low" | "Warning";

type HistoryItem = {
  id: number | string;
  time: string;
  humidity: number;
  temperatureC: number;
  source: ReadingSource;
  status: ReadingStatus;
};

type ApiReading = {
  id: string;
  humidity: number;
  temperatureC: number;
  source: string;
  deviceId: string | null;
  recordedAt: string;
};

const MAX_POINTS = 30;
const REALTIME_POLL_INTERVAL_MS = 15000;

const seedReadings: Array<{ humidity: number; temperatureC: number }> = [
  { humidity: 42, temperatureC: 26.1 },
  { humidity: 43, temperatureC: 26.3 },
  { humidity: 45, temperatureC: 26.5 },
  { humidity: 44, temperatureC: 26.7 },
  { humidity: 46, temperatureC: 26.8 },
  { humidity: 45, temperatureC: 27.0 },
  { humidity: 47, temperatureC: 27.2 },
  { humidity: 48, temperatureC: 27.4 },
  { humidity: 47, temperatureC: 27.1 },
  { humidity: 49, temperatureC: 27.5 },
  { humidity: 50, temperatureC: 27.8 },
  { humidity: 48, temperatureC: 27.4 },
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number(value)));
}

function getTrend(values: number[]): "Rising" | "Falling" | "Stable" {
  if (values.length < 2) return "Stable";
  const diff = values[values.length - 1] - values[values.length - 2];
  if (diff > 0.25) return "Rising";
  if (diff < -0.25) return "Falling";
  return "Stable";
}

function toReadingStatus(humidity: number, temperatureC: number): ReadingStatus {
  if (humidity < 30) return "Low";
  if (humidity > 75 || temperatureC > 29) return "Warning";
  return "Normal";
}

function buildPath(values: number[], minFloor: number, maxCeil: number): string {
  if (values.length === 0) return "";

  const width = 700;
  const height = 240;
  const min = Math.min(...values, minFloor);
  const max = Math.max(...values, maxCeil);
  const span = Math.max(1, max - min);
  const step = width / Math.max(values.length - 1, 1);

  return values
    .map((value, index) => {
      const x = index * step;
      const y = height - ((value - min) / span) * (height - 20) - 10;
      return `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");
}

function buildAreaPath(linePath: string): string {
  if (!linePath) return "";
  return `${linePath} L 700 240 L 0 240 Z`;
}

export function HumidityDashboard() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const hasRealtimeConfig = Boolean(supabaseUrl && supabaseAnonKey);

  const historyId = useRef(1);
  const latestRef = useRef(seedReadings[seedReadings.length - 1]);
  const isFetchingRef = useRef(false);

  const [humidityData, setHumidityData] = useState<number[]>(seedReadings.map((item) => item.humidity));
  const [temperatureData, setTemperatureData] = useState<number[]>(seedReadings.map((item) => item.temperatureC));
  const [history, setHistory] = useState<HistoryItem[]>(() => {
    const now = new Date();
    return [
      {
        id: 0,
        time: now.toLocaleString(),
        humidity: latestRef.current.humidity,
        temperatureC: latestRef.current.temperatureC,
        source: "seed",
        status: toReadingStatus(latestRef.current.humidity, latestRef.current.temperatureC),
      },
    ];
  });

  const [lastUpdated, setLastUpdated] = useState<string>(() => new Date().toLocaleTimeString());
  const [isLoadingApi, setIsLoadingApi] = useState(false);
  const [isRealtimeConnected, setIsRealtimeConnected] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const currentHumidity = humidityData[humidityData.length - 1] ?? seedReadings[seedReadings.length - 1].humidity;
  const currentTemperature =
    temperatureData[temperatureData.length - 1] ?? seedReadings[seedReadings.length - 1].temperatureC;

  const avgHumidity = useMemo(() => {
    if (humidityData.length === 0) return 0;
    return humidityData.reduce((acc, value) => acc + value, 0) / humidityData.length;
  }, [humidityData]);

  const avgTemperature = useMemo(() => {
    if (temperatureData.length === 0) return 0;
    return temperatureData.reduce((acc, value) => acc + value, 0) / temperatureData.length;
  }, [temperatureData]);

  const humidityTrend = useMemo(() => getTrend(humidityData), [humidityData]);
  const temperatureTrend = useMemo(() => getTrend(temperatureData), [temperatureData]);

  const humidityLinePath = useMemo(() => buildPath(humidityData, 20, 90), [humidityData]);
  const temperatureLinePath = useMemo(() => buildPath(temperatureData, 15, 40), [temperatureData]);
  const humidityAreaPath = useMemo(() => buildAreaPath(humidityLinePath), [humidityLinePath]);

  const loadRecentReadings = useCallback(async () => {
    if (isFetchingRef.current) {
      return;
    }

    isFetchingRef.current = true;
    setIsLoadingApi(true);
    setApiError(null);

    try {
      const response = await fetch("/api/readings?limit=30", { cache: "no-store" });
      if (!response.ok) {
        throw new Error("Unable to fetch readings");
      }

      const payload = (await response.json()) as { readings?: ApiReading[] };
      const readings = Array.isArray(payload.readings) ? payload.readings : [];

      if (readings.length === 0) {
        return;
      }

      const descending = readings.map((item, index) => {
        const humidity = clamp(item.humidity, 0, 100);
        const temperatureC = clamp(item.temperatureC, -40, 125);
        const recordedAt = new Date(item.recordedAt);
        const timestamp = Number.isNaN(recordedAt.getTime()) ? new Date() : recordedAt;

        return {
          id: item.id || `api-${index}`,
          humidity,
          temperatureC,
          source: (item.source as ReadingSource) ?? "api",
          status: toReadingStatus(humidity, temperatureC),
          time: timestamp.toLocaleString(),
          recordedAt: timestamp,
        };
      });

      const ascending = [...descending].reverse();

      setHumidityData(ascending.map((item) => item.humidity).slice(-MAX_POINTS));
      setTemperatureData(ascending.map((item) => item.temperatureC).slice(-MAX_POINTS));
      setHistory(
        descending.slice(0, 50).map((item) => ({
          id: item.id,
          humidity: item.humidity,
          temperatureC: item.temperatureC,
          source: item.source,
          status: item.status,
          time: item.time,
        })),
      );

      const latest = descending[0];
      latestRef.current = { humidity: latest.humidity, temperatureC: latest.temperatureC };
      setLastUpdated(latest.recordedAt.toLocaleTimeString());
    } catch {
      setApiError("Could not load Supabase readings yet.");
    } finally {
      setIsLoadingApi(false);
      isFetchingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void loadRecentReadings();
  }, [loadRecentReadings]);

  useEffect(() => {
    if (!hasRealtimeConfig) {
      return;
    }

    const supabase = createClient(supabaseUrl as string, supabaseAnonKey as string);
    const channel = supabase
      .channel("sensor-readings-live")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "sensor_readings",
        },
        () => {
          void loadRecentReadings();
        },
      )
      .subscribe((status) => {
        setIsRealtimeConnected(status === "SUBSCRIBED");
      });

    return () => {
      setIsRealtimeConnected(false);
      void supabase.removeChannel(channel);
    };
  }, [hasRealtimeConfig, loadRecentReadings, supabaseAnonKey, supabaseUrl]);

  useEffect(() => {
    if (hasRealtimeConfig) {
      return;
    }

    const interval = window.setInterval(() => {
      void loadRecentReadings();
    }, REALTIME_POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(interval);
    };
  }, [hasRealtimeConfig, loadRecentReadings]);

  return (
    <main className="min-h-screen bg-[#f7f8fc] px-4 py-6 text-[#101011] md:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
        <section className="rounded-2xl border border-[#F0F2F6] bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-2">
            <div>
              <div className="mb-2 inline-flex rounded-full bg-[#F3F0FF] px-3 py-1 text-xs font-medium text-[#6d5ed6]">
                Live Sensor Dashboard
              </div>
              <h1 className="text-2xl font-semibold">Humidity + Temperature Monitor</h1>
              <p className="mt-1 text-sm text-[#606266]">
                Plain production dashboard with Arduino ingest route and Supabase persistence.
              </p>
            </div>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <article className="rounded-2xl border border-[#F0F2F6] bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold">Current Conditions</h2>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-[#eceffd] bg-[#fafbff] p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-[#606266]">Humidity</p>
                <p className="mt-2 text-4xl font-semibold">{currentHumidity.toFixed(1)}%</p>
                <p className="mt-1 text-xs text-[#606266]">Relative humidity</p>
              </div>
              <div className="rounded-2xl border border-[#eceffd] bg-[#fafbff] p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-[#606266]">Temperature</p>
                <p className="mt-2 text-4xl font-semibold">{currentTemperature.toFixed(1)}°C</p>
                <p className="mt-1 text-xs text-[#606266]">Degrees Celsius</p>
              </div>
            </div>

            <div className="mt-4 grid gap-2">
              <div className="flex items-center justify-between rounded-xl border border-[#F0F2F6] bg-[#fafbff] px-3 py-2.5 text-sm">
                <span className="text-[#606266]">Last Updated</span>
                <span className="font-medium">{lastUpdated}</span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-[#F0F2F6] bg-[#fafbff] px-3 py-2.5 text-sm">
                <span className="text-[#606266]">24h Average Humidity</span>
                <span className="font-medium">{avgHumidity.toFixed(1)}%</span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-[#F0F2F6] bg-[#fafbff] px-3 py-2.5 text-sm">
                <span className="text-[#606266]">24h Average Temperature</span>
                <span className="font-medium">{avgTemperature.toFixed(1)}°C</span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-[#F0F2F6] bg-[#fafbff] px-3 py-2.5 text-sm">
                <span className="text-[#606266]">Trends</span>
                <span className="font-medium">Humidity {humidityTrend} / Temp {temperatureTrend}</span>
              </div>
            </div>
          </article>

          <article className="rounded-2xl border border-[#F0F2F6] bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold">Live Trends</h2>
            <div className="mt-4 h-60 overflow-hidden rounded-xl border border-[#F0F2F6] bg-[#fafbff]">
              <svg
                viewBox="0 0 700 240"
                preserveAspectRatio="none"
                className="h-full w-full"
                role="img"
                aria-labelledby="trend-chart-title"
              >
                <title id="trend-chart-title">Humidity and temperature trend chart</title>
                <defs>
                  <linearGradient id="humidityFillGradient" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#8771FF" stopOpacity="0.24" />
                    <stop offset="100%" stopColor="#8771FF" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d={humidityAreaPath} fill="url(#humidityFillGradient)" />
                <path d={humidityLinePath} fill="none" stroke="#8771FF" strokeWidth="3" />
                <path d={temperatureLinePath} fill="none" stroke="#23a7a0" strokeWidth="2.5" strokeDasharray="6 4" />
              </svg>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-[#F3F0FF] px-3 py-1 font-medium text-[#6d5ed6]">Humidity line</span>
              <span className="rounded-full bg-[#E9F9F7] px-3 py-1 font-medium text-[#147d77]">Temperature line</span>
            </div>
          </article>
        </section>

        <section className="rounded-2xl border border-[#F0F2F6] bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Recent Readings</h2>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  isRealtimeConnected
                    ? "bg-emerald-50 text-emerald-700"
                    : hasRealtimeConfig
                      ? "bg-amber-50 text-amber-700"
                      : "bg-[#F3F0FF] text-[#6d5ed6]"
                }`}
              >
                {isRealtimeConnected ? "Realtime On" : hasRealtimeConfig ? "Realtime Connecting" : "Polling Mode"}
              </span>
              <button
                type="button"
                onClick={() => void loadRecentReadings()}
                className="h-10 rounded-full border border-[#F0F2F6] bg-[#f6f7fb] px-4 text-xs font-medium text-[#2a2b2e] transition hover:bg-[#eceef4]"
              >
                {isLoadingApi ? "Refreshing..." : "Refresh from Supabase"}
              </button>
            </div>
          </div>

          {apiError ? <p className="mt-2 text-sm text-red-600">{apiError}</p> : null}

          <div className="mt-3 max-h-72 overflow-x-auto overflow-y-auto rounded-xl border border-[#F0F2F6]">
            <table className="min-w-[700px] w-full border-collapse text-sm">
              <thead className="sticky top-0 bg-[#f7f8fc] text-left text-[#606266]">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Timestamp</th>
                  <th className="px-3 py-2.5 font-medium">Humidity (%)</th>
                  <th className="px-3 py-2.5 font-medium">Temperature (°C)</th>
                  <th className="px-3 py-2.5 font-medium">Source</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {history.map((item) => (
                  <tr key={item.id} className="border-t border-[#F0F2F6] bg-white">
                    <td className="px-3 py-2.5">{item.time}</td>
                    <td className="px-3 py-2.5">{item.humidity.toFixed(1)}</td>
                    <td className="px-3 py-2.5">{item.temperatureC.toFixed(1)}</td>
                    <td className="px-3 py-2.5">{item.source}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                          item.status === "Warning"
                            ? "bg-red-50 text-red-700"
                            : item.status === "Low"
                              ? "bg-amber-50 text-amber-700"
                              : "bg-[#F3F0FF] text-[#6d5ed6]"
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
