import { generateXpm2 } from "@busy-app/busy-lib";
import type { SightingTelemetry } from "./sightings.js";

const WIDTH = 72;
const HEIGHT = 16;
const HORIZON_Y = 15;
const MIN_ARC_Y = 0;
const MAX_ARC_Y = 9;
const PEAK_X = 35.5;

const PALETTE: Record<string, string> = {
  ".": "#00000000",
  h : "#1B4332FF", // DEEP PINE "h"orizon; ALT: "#0D3314FF",
  a: "#1D4E89FF", // ORBITAL BLUE "a"rc; ALT: #164E63FF",
};

export function elevationToY(deg: number): number {
  const raw = Math.round(MAX_ARC_Y - ((deg - 10) / (90 - 10)) * MAX_ARC_Y);
  return Math.min(MAX_ARC_Y, Math.max(MIN_ARC_Y, raw));
}

export function buildPassArcXpm2(telemetry: SightingTelemetry): string {
  const grid = Array.from({ length: HEIGHT }, () => Array<string>(WIDTH).fill("."));

  // Subtle horizon baseline along y = 15
  for (let x = 0; x < WIDTH; x++) {
    grid[HORIZON_Y][x] = "h";
  }

  const yStart = elevationToY(telemetry.appearDeg);
  const yEnd = elevationToY(telemetry.disappearDeg);
  const yPeak = Math.min(elevationToY(telemetry.maxElevationDeg), yStart, yEnd);

  for (let x = 0; x < WIDTH; x++) {
    const t = x <= 35 ? (PEAK_X - x) / PEAK_X : (x - PEAK_X) / PEAK_X;
    const edgeY = x <= 35 ? yStart : yEnd;
    const y = Math.min(
      MAX_ARC_Y,
      Math.max(MIN_ARC_Y, Math.round(yPeak + (edgeY - yPeak) * t * t)),
    );

    grid[y][x] = "a";
  }

  return generateXpm2({
    palette: PALETTE,
    grid: grid.map((row) => row.join("")),
  });
}

export const START_PIXEL_COLOR = "#22C55EFF"; //#2EC4B6FF"; // bright green start/appear pixel ALT: Tealish
export const END_PIXEL_COLOR = "#E76F51FF"; //##F87171FF"; // coral red end/disappear pixel

export function buildSinglePixelXpm2(color: string): string {
  return generateXpm2({
    palette: { p: color },
    grid: ["p"],
  });
}

export function getPassEndpointCoords(telemetry: SightingTelemetry): {
  yStart: number;
  yEnd: number;
} {
  return {
    yStart: elevationToY(telemetry.appearDeg),
    yEnd: elevationToY(telemetry.disappearDeg),
  };
}