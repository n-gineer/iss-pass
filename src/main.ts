import { device } from "@shared/device";
import { selectNextSighting, type Sighting } from "@shared/sightings";
import { column, render, type Node } from "@busy-app/busy-lib";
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

function settingString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : fallback;
}

function locationFrame(location: string): Node {
  return {
    type: "text",
    id: "location",
    text: location,
    font: "bold",
    color: WHITE,
    width: 72,
    scroll_rate: 900,
    scroll_start_delay: 1000,
    scroll_repeat_delay: 2500,
  };
}

function firstRowFrame(firstRow: string): Node {
  return {
    type: "text",
    id: "first-row",
    text: firstRow,
    font: "small",
    color: SUBTLE_WHITE,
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
    elements: render(column({
      width: 72,
      height: 16,
      justify: "center",
      align: "center",
      gap: 1,
    }, [
      locationFrame(location),
      firstRowFrame(bottomText),
    ]), { width: 72, height: 16 }),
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

function formatSighting(sighting: Sighting): string {
  return `${sighting.date} | ${sighting.visible} | ${sighting.maxHeight} | ${sighting.appears} | ${sighting.disappears}`;
}

async function lookupCityPage(slug: string): Promise<{ firstRow: Sighting | null }> {
  const response = await fetch(`${NASA_CITY_PAGE_BASE}${slug}.html`);
  const html = await response.text();
  return {
    firstRow: selectNextSighting(html, Date.now()),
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
