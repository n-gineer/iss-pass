import { device } from "@shared/device";
import {
  formatCountdown,
  // formatSightingDetails, // no longer needed for new sighting elements
  parseSightingTelemetry,
  selectNextSighting,
  type Sighting,
  type SightingTelemetry,
} from "@shared/sightings";
import { column, render, row, stack, textWidth, type Node } from "@busy-app/busy-lib";
import {
  buildPassArcXpm2,
  buildSinglePixelXpm2,
  END_PIXEL_COLOR,
  getPassEndpointCoords,
  START_PIXEL_COLOR,
} from "@shared/arc";
import manifest from "./appmeta/manifest.json";

const APP = manifest.id;
// const WHITE = "#FFFFFFFF";
const MOONLIGHT = "#E2E8F0FF";
const TWILIGHT = "#64748BFF";
const SOFT_SILVER ="#CBD5E1FF";
const SUBTLE_WHITE = "#FFFFFF80";
const HORIZON_CYAN = "#48CAE4FF"; //SKY_CYAN = "#38BDF8FF";
const SOFT_AMBER = "#F4A261FF"; //WARM_AMBER = "#FBBF24FF";

// Soft, legible colors (visible on black LED display without glaring brightness) 
const TIMER_GREEN = "#86EFACFF"; // Light Green (&gt; 1 day)
const TIMER_YELLOW = "#FCD34DFF"; // Light Yellow (1 hour to 1 day)
const TIMER_RED = "#FCA5A5FF"; // Light Red (&lt;= 1 hour)

const SCREEN_WIDTH = 72;
const SCREEN_HEIGHT = 16;
const TOP_ROW_GAP = 2;
const TIMER_FONT = "small" as const;

const DEFAULT_COUNTRY = "United States";
const DEFAULT_REGION = "DC";
const DEFAULT_CITY = "NASA Headquarters";

const NASA_CITY_PAGE_BASE = "https://iss-sts.hqmce.nasa.gov/iss-sts-cities-html/";

const DAY_MS = 24 * 60 * 60 * 1000; // 86,400,000 ms
const HOUR_MS = 60 * 60 * 1000; // 3,600,000 ms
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

function getTimerColor(msToStart: number): string { 
  if (msToStart > DAY_MS) { 
    return TIMER_GREEN; 
  } else if (msToStart > HOUR_MS) { 
    return TIMER_YELLOW; 
  } else { 
    return TIMER_RED; 
  } 
}

function settingString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : fallback;
}

function timerFrame(timerText: string, color: string): Node {
  return {
    type: "text",
    id: "timer",
    text: timerText,
    font: TIMER_FONT,
    color,
  };
}

function locationFrame(location: string, width: number): Node {
  return {
    type: "text",
    id: "location",
    text: location,
    font: "bold",
    color: TWILIGHT,
    width,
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
    width: SCREEN_WIDTH,
    scroll_rate: 700,
    scroll_start_delay: 1000,
    scroll_repeat_delay: 2500,
  };
}

function telemetryTextNode(id: string, text: string, color: string): Node {
  return {
    type: "text",
    id,
    text,
    font: "small",
    color,
  };
}

function bottomTelemetryRow(telemetry: SightingTelemetry): Node {
  return row({
    width: SCREEN_WIDTH,
    justify: "between",
    align: "baseline",
  }, [
    row({ gap: 0, align: "baseline" }, [
      telemetryTextNode("appear-deg", `${telemetry.appearDeg}`, SOFT_SILVER), //omitted ° to save pixels
      telemetryTextNode("appear-dir", telemetry.appearDir, HORIZON_CYAN),
    ]),
    row({ gap: 0, align: "baseline" }, [
      telemetryTextNode("max-deg", `${telemetry.maxElevationDeg}°`, SOFT_SILVER),
      telemetryTextNode("visible-dur", `${telemetry.visibleMinutes}m`, SOFT_AMBER),
    ]),
    row({ gap: 0, align: "baseline" }, [
      telemetryTextNode("disappear-deg", `${telemetry.disappearDeg}`, SOFT_SILVER), //omitted ° to save pixels
      telemetryTextNode("disappear-dir", telemetry.disappearDir, HORIZON_CYAN),
    ]),
  ]);
}


function buildLayoutElements(
  timerText: string,
  location: string,
  bottomText: string,
  telemetry: SightingTelemetry | null = null,
  timerColor: string,
) {
  const topChildren: Node[] = [];
  let locationWidth = SCREEN_WIDTH;

  if (timerText.length > 0) {
    const timerWidth = textWidth(timerText, TIMER_FONT);
    locationWidth = Math.max(1, SCREEN_WIDTH - timerWidth - TOP_ROW_GAP);
    topChildren.push(timerFrame(timerText, timerColor));
  }

  topChildren.push(locationFrame(location, locationWidth));

  const bottomNode = telemetry
    ? bottomTelemetryRow(telemetry)
    : firstRowFrame(bottomText);

  const foreground = column({
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT,
    justify: "between",
    align: "start",
  }, [
    row({
      width: SCREEN_WIDTH,
      justify: "start",
      align: "start", //changed from baseline to start to get away from arc path
      gap: TOP_ROW_GAP,
    }, topChildren),
    bottomNode,
  ]);
  
    let root: Node = foreground;

  if (telemetry) {
    const { yStart, yEnd } = getPassEndpointCoords(telemetry);
    root = stack({}, [
      {
        type: "xpmbitmap",
        id: "pass-arc",
        data: buildPassArcXpm2(telemetry),
        width: SCREEN_WIDTH,
        height: SCREEN_HEIGHT,
      },
      foreground,
      {
        type: "xpmbitmap",
        id: "pass-start",
        data: buildSinglePixelXpm2(START_PIXEL_COLOR),
        width: 1,
        height: 1,
        dx: 0,
        dy: yStart,
      },
      {
        type: "xpmbitmap",
        id: "pass-end",
        data: buildSinglePixelXpm2(END_PIXEL_COLOR),
        width: 1,
        height: 1,
        dx: SCREEN_WIDTH - 1,
        dy: yEnd,
      },
    ]);
  }

  return render(root, { width: SCREEN_WIDTH, height: SCREEN_HEIGHT });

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

  let targetTimerText = "";
  let targetLocation = "";
  let targetBottomText = "";
  let targetTelemetry: SightingTelemetry | null = null;
  let targetKey = "";
  let targetTimerColor = MOONLIGHT;
  let drawnKey = "";
  const drawnById = new Map<string, string>();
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
      while (!stopped && targetKey !== drawnKey) {
        const stepKey = targetKey;
        const nextElements = buildLayoutElements(
          targetTimerText,
          targetLocation,
          targetBottomText,
          targetTelemetry,
          targetTimerColor,
        );

        const nextIds = new Set<string>();
        const serializedNext: Array<{ id: string; serialized: string }> = [];
        const changedElements: typeof nextElements = [];

        for (const el of nextElements) {
          if (!el.id) continue;
          nextIds.add(el.id);
          const serialized = JSON.stringify(el);
          serializedNext.push({ id: el.id, serialized });
          if (drawnById.get(el.id) !== serialized) {
            changedElements.push(el);
          }
        }

        const removedIds: string[] = [];
        for (const prevId of drawnById.keys()) {
          if (!nextIds.has(prevId)) {
            removedIds.push(prevId);
          }
        }

        if (removedIds.length > 0) {
          await device.DisplayClear({
            application_name: APP,
            element_ids: removedIds,
          });
          for (const id of removedIds) {
            drawnById.delete(id);
          }
          if (stopped) break;
        }

        if (changedElements.length > 0) {
          await device.DisplayDraw({
            application_name: APP,
            priority: 50,
            elements: nextElements, //modified from changedElements based on Gemini's supposition that 
            // new trajectory wrote background over timer and somehow timer never got out. I'm not convinced
            // Tested with --> currentSighting.eligibleUntilMs = nowMs + 10_000; // Forces pass to expire 10s after launch, used right after  const nowMs = Date.now();
          });
          for (const entry of serializedNext) {
            drawnById.set(entry.id, entry.serialized);
          }
        }

        drawnKey = stepKey;
      }
    } finally {
      drawInFlight = false;
    }
  };

  const requestDraw = (
  nextTimerText: string,
  nextLocation: string,
  nextBottomText: string,
  nextTelemetry: SightingTelemetry | null = null,
  nextTimerColor: string = MOONLIGHT,
  ) => {
    if (stopped) return;
    const telemetryKey = nextTelemetry ? JSON.stringify(nextTelemetry) : "";
    const nextKey = `${nextTimerText}\0${nextLocation}\0${nextBottomText}\0${telemetryKey}\0${nextTimerColor}`;
    targetTimerText = nextTimerText;
    targetLocation = nextLocation;
    targetBottomText = nextBottomText;
    targetTelemetry = nextTelemetry;
    targetTimerColor = nextTimerColor;
    targetKey = nextKey;
    if (targetKey === drawnKey) return;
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

    const msToStart = currentSighting.startMs - nowMs;
    const timerColor = getTimerColor(msToStart);

    requestDraw(
      formatCountdown(currentSighting.startMs, nowMs),
      "", // city, Don't need city displayed perpetually
      "", // don't need row listing anymore. formatSightingDetails(currentSighting),
      parseSightingTelemetry(currentSighting),
      timerColor,
    );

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
        requestDraw("", city, "No first sighting found");
        scheduleNext(EMPTY_REFRESH_MS, () => {
          void refreshSighting().catch(report);
        });
        return;
      }
    } catch (error) {
      if (stopped) return;
      report(error);
      currentSighting = null;
      requestDraw("", city, "Lookup failed");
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
    // 1. Draw initial startup screen with the city name
    requestDraw("", city, "Fetching first sighting...");

    // 2. Block/pause for 2 seconds before fetching & starting countdown 
    await new Promise((resolve) => setTimeout(resolve, 2000)); 
    if (stopped) return;
    
    // 3. Hand off to data fetching and active tracking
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
