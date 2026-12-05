import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPassArcXpm2,
  buildSinglePixelXpm2,
  END_PIXEL_COLOR,
  elevationToY,
  getPassEndpointCoords,
  START_PIXEL_COLOR,
} from "../shared/arc.ts";

/**
 * Helper to parse the pixel grid rows out of an XPM2 string.
 * XPM2 format:
 *   line 0: "! XPM2"
 *   line 1: "<width> <height> <numColors> <charsPerPixel>"
 *   lines 2 .. 2 + numColors - 1: palette entries
 *   next <height> lines: pixel rows
 */
function parseXpm2Rows(xpm2) {
  const lines = xpm2.trim().split(/\r?\n/);
  assert.equal(lines[0], "! XPM2");

  const [width, height, numColors, charsPerPixel] = lines[1]
    .trim()
    .split(/\s+/)
    .map(Number);

  assert.equal(width, 72);
  assert.equal(height, 16);
  assert.equal(charsPerPixel, 1);

  const rows = lines.slice(2 + numColors);
  assert.equal(rows.length, height);
  for (const row of rows) {
    assert.equal(row.length, width);
  }

  return rows;
}

test("elevationToY maps 10°..90° to rows 9..0 with clamping", () => {
  assert.equal(elevationToY(10), 9);
  assert.equal(elevationToY(50), 5);
  assert.equal(elevationToY(90), 0);

  // Clamping out-of-range values
  assert.equal(elevationToY(5), 9);
  assert.equal(elevationToY(95), 0);
});

test("buildPassArcXpm2 renders 72x16 grid, y=15 horizon, and y=10 blank gap", () => {
  const passes = [
    // Low pass (12° peak)
    { appearDeg: 10, appearDir: "NW", maxElevationDeg: 12, visibleMinutes: 2, disappearDeg: 10, disappearDir: "NNE" },
    // Mid pass (45° peak)
    { appearDeg: 10, appearDir: "WSW", maxElevationDeg: 45, visibleMinutes: 5, disappearDeg: 14, disappearDir: "ENE" },
    // Zenith pass (88° peak)
    { appearDeg: 12, appearDir: "SW", maxElevationDeg: 88, visibleMinutes: 7, disappearDeg: 10, disappearDir: "NE" },
  ];

  for (const telemetry of passes) {
    const xpm2 = buildPassArcXpm2(telemetry);
    const rows = parseXpm2Rows(xpm2);

    // Row y = 15 is the subtle horizon line across all 72 columns
    assert.equal(rows[15], "h".repeat(72));

    // Row y = 10 (1-pixel blank gap above bottom text) must remain completely transparent
    assert.equal(rows[10], ".".repeat(72));

    // Rows y = 11..14 (bottom text area) must remain completely transparent
    for (let y = 11; y <= 14; y++) {
      assert.equal(rows[y], ".".repeat(72));
    }

    // Start (x = 0), peak (x = 35 & 36), and end (x = 71) arc pixels match expected elevations
    const expectedStartY = elevationToY(telemetry.appearDeg);
    const expectedPeakY = elevationToY(telemetry.maxElevationDeg);
    const expectedEndY = elevationToY(telemetry.disappearDeg);

    assert.equal(rows[expectedStartY][0], "a");
    assert.equal(rows[expectedPeakY][35], "a");
    assert.equal(rows[expectedPeakY][36], "a");
    assert.equal(rows[expectedEndY][71], "a");
  }
});

test("buildSinglePixelXpm2 and getPassEndpointCoords produce 1x1 endpoint bitmaps and coordinates", () => {
  const telemetry = {
    appearDeg: 10,
    appearDir: "WSW",
    maxElevationDeg: 68,
    visibleMinutes: 6,
    disappearDeg: 26,
    disappearDir: "ENE",
  };

  const coords = getPassEndpointCoords(telemetry);
  assert.deepEqual(coords, {
    yStart: elevationToY(10),
    yEnd: elevationToY(26),
  });

  const startXpm2 = buildSinglePixelXpm2(START_PIXEL_COLOR);
  const startLines = startXpm2.trim().split(/\r?\n/);
  assert.equal(startLines[0], "! XPM2");
  assert.equal(startLines[1], "1 1 1 1");
  assert.ok(startLines[2].toLowerCase().includes(START_PIXEL_COLOR.slice(0, 7).toLowerCase()));
  assert.equal(startLines[3], "p");

  const endXpm2 = buildSinglePixelXpm2(END_PIXEL_COLOR);
  const endLines = endXpm2.trim().split(/\r?\n/);
  assert.equal(endLines[0], "! XPM2");
  assert.equal(endLines[1], "1 1 1 1");
  assert.ok(endLines[2].toLowerCase().includes(END_PIXEL_COLOR.slice(0, 7).toLowerCase()));
  assert.equal(endLines[3], "p");
});
