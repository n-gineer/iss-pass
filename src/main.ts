import { device } from "@shared/device";
import type { TextElement } from "@busy-app/busy-lib";
import manifest from "./appmeta/manifest.json";

const APP = manifest.id;
const TICK_MS = 1000;
const WHITE = "#FFFFFFFF";
const SUBTLE_WHITE = "#FFFFFF80";

const DEFAULT_COUNTRY = "United States";
const DEFAULT_REGION = "DC";
const DEFAULT_CITY = "NASA Headquarters";

interface AppSettings {
  values?: {
    country?: unknown;
    region?: unknown;
    city?: unknown;
  };
}

function settingString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : fallback;
}

function locationFrame(location: string): TextElement {
  return {
    type: "text",
    id: "location",
    text: location,
    font: "bold",
    color: WHITE,
    x: 36,
    y: 1,
    align: "top_mid",
    width: 72,
    scroll_rate: 900,
    scroll_start_delay: 1000,
    scroll_repeat_delay: 2500,
  };
}

function countdownFrame(ticks: number): TextElement {
  return {
    type: "text",
    id: "ticks",
    text: String(ticks),
    font: "small",
    color: SUBTLE_WHITE,
    x: 36,
    y: 15,
    align: "bottom_mid",
  };
}

async function drawLocation(location: string): Promise<void> {
  await device.DisplayDraw({
    application_name: APP,
    priority: 50,
    elements: [locationFrame(location)],
  });
}

async function drawCountdown(ticks: number): Promise<void> {
  await device.DisplayDraw({
    application_name: APP,
    priority: 50,
    elements: [countdownFrame(ticks)],
  });
}

function cleanLocationName(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9 -]/g, "")
    .replace(/\s+/g, "_");
}

function buildLocationSlug(country: unknown, region: unknown, city: unknown): string {
  const cleanCountry = cleanLocationName(settingString(country, DEFAULT_COUNTRY));
  const cleanRegion = cleanLocationName(settingString(region, ""));
  const cleanCity = cleanLocationName(settingString(city, DEFAULT_CITY));

  return cleanRegion
    ? `${cleanCountry}-${cleanRegion}-${cleanCity}`
    : `${cleanCountry}-${cleanCity}`;
}

async function main(): Promise<void> {
  let ticks = 0;
  let stopped = false;
  let location = buildLocationSlug(DEFAULT_COUNTRY, DEFAULT_REGION, DEFAULT_CITY);

  const report = (error: unknown) =>
    console.error(`${APP}: ${error instanceof Error ? error.message : String(error)}`);

  try {
    const settings = await device.AppsSettingsGet({ app_id: APP }) as AppSettings;
    location = buildLocationSlug(
      settings.values?.country,
      settings.values?.region,
      settings.values?.city,
    );
  } catch (error) {
    console.warn(`${APP}: Could not read settings: ${error instanceof Error ? error.message : String(error)}`);
  }

  await drawLocation(location).catch(report);
  await drawCountdown(ticks).catch(report);

  const timer = setInterval(() => {
    ticks += 1;
    void drawCountdown(ticks).catch(report);
  }, TICK_MS);

  const unbind = listen("input", (event) => {
    if (stopped || event.key !== "back" || event.action !== "short") return;

    stopped = true;
    clearInterval(timer);
    setTimeout(unbind, 0);
  });
}

void main().catch((error) =>
  console.error(`${APP}: ${error instanceof Error ? error.message : String(error)}`),
);
