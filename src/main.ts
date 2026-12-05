import { device } from "@shared/device";
import type { TextElement } from "@busy-app/busy-lib";
import manifest from "./appmeta/manifest.json";

const APP = manifest.id;
const WHITE = "#FFFFFFFF";
const SUBTLE_WHITE = "#FFFFFF80";

const DEFAULT_COUNTRY = "United States";
const DEFAULT_REGION = "DC";
const DEFAULT_CITY = "NASA Headquarters";

const NASA_CITY_PAGE_BASE = "https://iss-sts.hqmce.nasa.gov/iss-sts-cities-html/";

interface AppSettings {
  values?: {
    country?: unknown;
    region?: unknown;
    city?: unknown;
  };
}

interface Sighting {
  date: string;
  visible: string;
  maxHeight: string;
  appears: string;
  disappears: string;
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

function firstRowFrame(firstRow: string): TextElement {
  return {
    type: "text",
    id: "first-row",
    text: firstRow,
    font: "small",
    color: SUBTLE_WHITE,
    x: 36,
    y: 15,
    align: "bottom_mid",
    width: 72,
    scroll_rate: 700,
    scroll_start_delay: 1000,
    scroll_repeat_delay: 2500,
  };
}

async function drawFrame(location: string, bottomText: string): Promise<void> {
  await device.DisplayDraw({
    application_name: APP,
    priority: 50,
    elements: [
      locationFrame(location),
      firstRowFrame(bottomText),
    ],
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
  const rawRegion = typeof region === "string" ? region.trim() : "";
  const cleanRegion = rawRegion.length === 0 || /^none$/i.test(rawRegion)
    ? "None"
    : cleanLocationName(rawRegion);
  const cleanCity = cleanLocationName(settingString(city, DEFAULT_CITY));

  return `${cleanCountry}-${cleanRegion}-${cleanCity}`;
}

function decodeHtmlText(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .replace(/[^\x20-\x7E]/g, "")
    .trim();
}

function parseFirstTableRow(html: string): Sighting | null {
  const tableStart = html.search(/<table/i);
  if (tableStart < 0) return null;

  const table = html.slice(tableStart);
  const rowPattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowPattern.exec(table)) !== null) {
    if (/<th\b/i.test(rowMatch[1])) continue;

    const cells: string[] = [];
    const cellPattern = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
    let cellMatch: RegExpExecArray | null;

    while ((cellMatch = cellPattern.exec(rowMatch[1])) !== null) {
      const cell = decodeHtmlText(cellMatch[1]);
      if (cell.length > 0) cells.push(cell);
    }

    if (cells.length !== 5) continue;

    return {
      date: cells[0],
      visible: cells[1],
      maxHeight: cells[2],
      appears: cells[3],
      disappears: cells[4],
    };
  }

  return null;
}

function formatSighting(sighting: Sighting): string {
  return `${sighting.date} | ${sighting.visible} | ${sighting.maxHeight} | ${sighting.appears} | ${sighting.disappears}`;
}

async function lookupCityPage(slug: string): Promise<{ firstRow: Sighting | null }> {
  const response = await fetch(`${NASA_CITY_PAGE_BASE}${slug}.html`);
  const html = await response.text();
  return {
    firstRow: parseFirstTableRow(html),
  };
}

async function main(): Promise<void> {
  let stopped = false;
  let location = buildLocationSlug(DEFAULT_COUNTRY, DEFAULT_REGION, DEFAULT_CITY);
  let city = settingString(DEFAULT_CITY, "Location");

  const report = (error: unknown) =>
    console.error(`${APP}: ${error instanceof Error ? error.message : String(error)}`);

  try {
    const settings = await device.AppsSettingsGet({ app_id: APP }) as AppSettings;
    location = buildLocationSlug(
      settings.values?.country,
      settings.values?.region,
      settings.values?.city,
    );
    city = settingString(settings.values?.city, DEFAULT_CITY);
  } catch (error) {
    console.warn(`${APP}: Could not read settings: ${error instanceof Error ? error.message : String(error)}`);
  }

  await drawFrame(city, "Fetching first sighting...").catch(report);

  try {
    const lookup = await lookupCityPage(location);
    await drawFrame(
      city,
      lookup.firstRow ? formatSighting(lookup.firstRow) : "No first sighting found",
    ).catch(report);
  } catch (error) {
    await drawFrame(city, "Lookup failed").catch(report);
    report(error);
  }

  const unbind = listen("input", (event) => {
    if (stopped || event.key !== "back" || event.action !== "short") return;

    stopped = true;
    setTimeout(unbind, 0);
  });
}

void main().catch((error) =>
  console.error(`${APP}: ${error instanceof Error ? error.message : String(error)}`),
);
