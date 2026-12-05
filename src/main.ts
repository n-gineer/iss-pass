import { device } from "@shared/device";
import { formatCountdown, selectNextSighting, type Sighting } from "@shared/sightings";
import { column, render, type Node } from "@busy-app/busy-lib";
import manifest from "./appmeta/manifest.json";

const APP = manifest.id;
const WHITE = "#FFFFFFFF";
const SUBTLE_WHITE = "#FFFFFF80";

const DEFAULT_COUNTRY = "United States";
const DEFAULT_REGION = "DC";
const DEFAULT_CITY = "NASA Headquarters";

const NASA_CITY_PAGE_BASE = "https://iss-sts.hqmce.nasa.gov/iss-sts-cities-html/";

const MINUTE_MS = 60_000;
const BOUNDARY_BUFFER_MS = 50;
const EMPTY_REFRESH_MS = 15 * 60_000;
const INITIAL_BACKOFF_MS = 60_000;
const MAX_BACKOFF_MS = 15 * 60_000;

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

function formatSighting(sighting: Sighting, nowMs: number): string {
  const countdown = formatCountdown(sighting.startMs, nowMs);
  return `${countdown} | ${sighting.visible} | ${sighting.maxHeight} | ${sighting.appears} | ${sighting.disappears}`;
}

async function lookupCityPage(slug: string): Promise<{ firstRow: Sighting | null }> {
  const response = await fetch(`${NASA_CITY_PAGE_BASE}${slug}.html`);
  const html = await response.text();
  return {
    firstRow: selectNextSighting(html, Date.now()),
  };
}

function main(): void {
  let stopped = false;
  let location = buildLocationSlug(DEFAULT_COUNTRY, DEFAULT_REGION, DEFAULT_CITY);
  let city = settingString(DEFAULT_CITY, "Location");

  let currentSighting: Sighting | null = null;
  let fetchInFlight = false;
  let backoffMs = INITIAL_BACKOFF_MS;
  let tickTimer: ReturnType<typeof setTimeout> | undefined;

  let targetLocation = "";
  let targetBottomText = "";
  let drawnLocation = "";
  let drawnBottomText = "";
  let drawInFlight = false;

  const report = (error: unknown) =>
    console.error(`${APP}: ${error instanceof Error ? error.message : String(error)}`);

  const clearTimer = () => {
    if (tickTimer !== undefined) {
      clearTimeout(tickTimer);
      tickTimer = undefined;
    }
  };

  const scheduleNext = (delayMs: number, action: () => void) => {
    clearTimer();
    if (stopped) return;
    tickTimer = setTimeout(() => {
      tickTimer = undefined;
      if (!stopped) action();
    }, Math.max(0, delayMs));
  };

  const flushDraw = async (): Promise<void> => {
    if (drawInFlight) return;
    drawInFlight = true;
    try {
      while (!stopped && (targetLocation !== drawnLocation || targetBottomText !== drawnBottomText)) {
        const nextLocation = targetLocation;
        const nextBottomText = targetBottomText;

        const allElements = render(column({
          width: 72,
          height: 16,
          justify: "center",
          align: "center",
          gap: 1,
        }, [
          locationFrame(nextLocation),
          firstRowFrame(nextBottomText),
        ]), { width: 72, height: 16 });

        const changedElements = allElements.filter((el) =>
          (el.id === "location" && nextLocation !== drawnLocation) ||
          (el.id === "first-row" && nextBottomText !== drawnBottomText),
        );

        if (changedElements.length > 0) {
          await device.DisplayDraw({
            application_name: APP,
            priority: 50,
            elements: changedElements,
          });
        }

        drawnLocation = nextLocation;
        drawnBottomText = nextBottomText;
      }
    } finally {
      drawInFlight = false;
    }
  };

  const requestDraw = (nextLocation: string, nextBottomText: string) => {
    if (stopped) return;
    targetLocation = nextLocation;
    targetBottomText = nextBottomText;
    if (targetLocation === drawnLocation && targetBottomText === drawnBottomText) return;
    void flushDraw().catch(report);
  };

  const updateAndSchedule = () => {
    if (stopped || fetchInFlight) return;

    if (!currentSighting) {
      scheduleNext(EMPTY_REFRESH_MS, () => {
        void refreshSighting().catch(report);
      });
      return;
    }

    const nowMs = Date.now();
    if (nowMs >= currentSighting.eligibleUntilMs) {
      void refreshSighting().catch(report);
      return;
    }

    requestDraw(city, formatSighting(currentSighting, nowMs));

    if (nowMs < currentSighting.startMs) {
      const msToNextMinute = MINUTE_MS - (nowMs % MINUTE_MS) + BOUNDARY_BUFFER_MS;
      const msToStart = currentSighting.startMs - nowMs + BOUNDARY_BUFFER_MS;
      scheduleNext(Math.min(msToNextMinute, msToStart), updateAndSchedule);
    } else {
      const msToEligibleEnd = currentSighting.eligibleUntilMs - nowMs + BOUNDARY_BUFFER_MS;
      scheduleNext(msToEligibleEnd, updateAndSchedule);
    }
  };

  const refreshSighting = async (): Promise<void> => {
    if (stopped || fetchInFlight) return;
    fetchInFlight = true;
    try {
      const lookup = await lookupCityPage(location);
      if (stopped) return;
      backoffMs = INITIAL_BACKOFF_MS;
      currentSighting = lookup.firstRow;
      if (!currentSighting) {
        requestDraw(city, "No first sighting found");
        scheduleNext(EMPTY_REFRESH_MS, () => {
          void refreshSighting().catch(report);
        });
        return;
      }
    } catch (error) {
      if (stopped) return;
      report(error);
      currentSighting = null;
      requestDraw(city, "Lookup failed");
      const delay = backoffMs;
      backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
      scheduleNext(delay, () => {
        void refreshSighting().catch(report);
      });
      return;
    } finally {
      fetchInFlight = false;
    }

    updateAndSchedule();
  };

  const start = async (): Promise<void> => {
    try {
      const settings = await device.AppsSettingsGet({ app_id: APP }) as AppSettings;
      if (stopped) return;
      location = buildLocationSlug(
        settings.values?.country,
        settings.values?.region,
        settings.values?.city,
      );
      city = settingString(settings.values?.city, DEFAULT_CITY);
    } catch (error) {
      console.warn(`${APP}: Could not read settings: ${error instanceof Error ? error.message : String(error)}`);
    }

    if (stopped) return;
    requestDraw(city, "Fetching first sighting...");
    await refreshSighting();
  };

  const unbind = listen("input", (event) => {
    if (stopped || event.key !== "back" || event.action !== "short") return;

    stopped = true;
    clearTimer();
    setTimeout(unbind, 0);
  });

  void start().catch(report);
}

main();
