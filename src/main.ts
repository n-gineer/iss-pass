import { device } from "@shared/device";
import { column, render, type Node } from "@busy-app/busy-lib";
import manifest from "./appmeta/manifest.json";

const APP = manifest.id;
const TICK_MS = 1000;
const LOCATION_REFRESH_MS = 12 * 3_600_000;
const LOCATION_API = "https://apps-api.busy.app/weather/v1/forecast";
const LOCATION_STORE_KEY = "place";

const WHITE = "#FFFFFFFF";
const SUBTLE_WHITE = "#FFFFFF80";

type Place = { lat: number; lon: number; name: string };

type WantedLocation =
  | { mode: "fixed"; place: Place }
  | { mode: "auto" };

interface LocationResponse {
  location?: {
    latitude?: unknown;
    longitude?: unknown;
    name?: unknown;
  };
}

function readLocationSetting(value: unknown): WantedLocation {
  const setting = value as
    | { mode?: unknown; lat?: unknown; lon?: unknown; name?: unknown }
    | null
    | undefined;

  if (
    setting?.mode === "fixed" &&
    typeof setting.lat === "number" &&
    typeof setting.lon === "number"
  ) {
    return {
      mode: "fixed",
      place: {
        lat: setting.lat,
        lon: setting.lon,
        name: typeof setting.name === "string" ? setting.name : "",
      },
    };
  }

  return { mode: "auto" };
}

function loadStoredPlace(): Place | null {
  try {
    const raw = localStorage.getItem(LOCATION_STORE_KEY);
    if (!raw) return null;

    const place = JSON.parse(raw) as Partial<Place>;
    if (
      typeof place.lat !== "number" ||
      typeof place.lon !== "number"
    ) {
      return null;
    }

    return {
      lat: place.lat,
      lon: place.lon,
      name: typeof place.name === "string" ? place.name : "",
    };
  } catch {
    return null;
  }
}

function storePlace(place: Place): void {
  try {
    localStorage.setItem(LOCATION_STORE_KEY, JSON.stringify(place));
  } catch (error) {
    console.warn(
      `${APP}: Could not store location: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function placeLabel(place: Place): string {
  if (place.name.trim().length > 0) return place.name;
  return `${place.lat.toFixed(2)}, ${place.lon.toFixed(2)}`;
}

async function lookupPlace(): Promise<Place> {
  const init: DeviceKeyRequestInit = {
    dispatcher: {
      connect: {
        useDeviceKey: true,
      },
    },
  };

  const response = await fetch(LOCATION_API, init);

  if (!response.ok) {
    throw new Error(`Location lookup HTTP ${response.status}`);
  }

  const body = await response.text();
  const start = body.indexOf('"location":');
  const end = start < 0 ? -1 : body.indexOf("}", start);

  if (end < 0) {
    throw new Error("Location lookup response has no location object");
  }

  const location = JSON.parse(
    body.slice(start + '"location":'.length, end + 1),
  ) as LocationResponse["location"];

  if (
    typeof location?.latitude !== "number" ||
    typeof location.longitude !== "number"
  ) {
    throw new Error("Location lookup response has no coordinates");
  }

  return {
    lat: location.latitude,
    lon: location.longitude,
    name: typeof location.name === "string" ? location.name : "",
  };
}

function frame(location: string, ticks: number): Node {
  return column({ justify: "center", align: "center" }, [
    { type: "text", id: "location", text: location, font: "bold", color: WHITE },
    {
      type: "text",
      id: "ticks",
      text: String(ticks),
      font: "small",
      color: SUBTLE_WHITE,
    },
  ]);
}

async function draw(location: string, ticks: number): Promise<void> {
  const elements = render(frame(location, ticks));
  await device.DisplayDraw({ application_name: APP, priority: 50, elements });
}

async function main(): Promise<void> {
  let ticks = 0;
  let location = "Loading...";
  let stopped = false;

  const stored = loadStoredPlace();
  if (stored) {
    location = placeLabel(stored);
  }

  void draw(location, ticks).catch((error) =>
    console.error(`${APP}: ${error instanceof Error ? error.message : String(error)}`),
  );

  let settings;
  try {
    settings = await device.AppsSettingsGet({ app_id: APP });
  } catch (error) {
    console.warn(`${APP}: Could not read settings: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (stopped) return;

  const wanted = readLocationSetting(settings?.values.location);

  if (wanted.mode === "fixed") {
    location = placeLabel(wanted.place);
    storePlace(wanted.place);
    void draw(location, ticks).catch((error) =>
      console.error(`${APP}: ${error instanceof Error ? error.message : String(error)}`),
    );
  } else {
    void lookupPlace()
      .then((place) => {
        if (stopped) return;
        storePlace(place);
        location = placeLabel(place);
        void draw(location, ticks).catch((error) =>
          console.error(`${APP}: ${error instanceof Error ? error.message : String(error)}`),
        );
      })
      .catch((error) => {
        if (stopped) return;
        console.warn(`${APP}: ${error instanceof Error ? error.message : String(error)}`);
        if (!stored) {
          location = "Set location";
          void draw(location, ticks).catch((error) =>
            console.error(`${APP}: ${error instanceof Error ? error.message : String(error)}`),
          );
        }
      });
  }

  const timer = setInterval(() => {
    ticks += 1;
    void draw(location, ticks).catch((error) =>
      console.error(`${APP}: ${error instanceof Error ? error.message : String(error)}`),
    );
  }, TICK_MS);

  let locationTimer: ReturnType<typeof setInterval> | undefined;
  if (wanted.mode === "auto") {
    locationTimer = setInterval(() => {
      void lookupPlace()
        .then((place) => {
          if (stopped) return;
          storePlace(place);
          location = placeLabel(place);
          void draw(location, ticks).catch((error) =>
            console.error(`${APP}: ${error instanceof Error ? error.message : String(error)}`),
          );
        })
        .catch((error) => {
          console.warn(`${APP}: ${error instanceof Error ? error.message : String(error)}`);
        });
    }, LOCATION_REFRESH_MS);
  }

  const unbind = listen("input", (event) => {
    if (stopped || event.key !== "back" || event.action !== "short") return;

    stopped = true;
    clearInterval(timer);
    if (locationTimer) clearInterval(locationTimer);
    setTimeout(unbind, 0);
  });
}

type DeviceKeyRequestInit = RequestInit & {
  dispatcher?: {
    connect?: {
      useDeviceKey?: boolean;
    };
  };
};

void main();
