import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatCountdown,
  formatSightingDetails,
  parseSightingTelemetry,
  selectNextSighting,
} from "../shared/sightings.ts";

function makeTableHtml(rows) {
  const trs = rows
    .map(
      (cells) =>
        `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`,
    )
    .join("\n");

  return `
    <html>
      <body>
        <table>
          <tr>
            <th>Date</th>
            <th>Visible</th>
            <th>Max Height</th>
            <th>Appears</th>
            <th>Disappears</th>
          </tr>
          ${trs}
        </table>
      </body>
    </html>
  `;
}

describe("selectNextSighting", () => {
  it("selects a future row", () => {
    const html = makeTableHtml([
      ["Wed Dec 02, 6:08 PM", "5 min", "17&deg;", "10&#176; above NW", "10&#xB0; above E"],
    ]);
    const now = new Date(2026, 11, 2, 18, 0, 0, 0).getTime();
    const expectedStartMs = new Date(2026, 11, 2, 18, 8, 0, 0).getTime();

    assert.deepEqual(selectNextSighting(html, now), {
      date: "Wed Dec 02, 6:08 PM",
      visible: "5 min",
      maxHeight: "17°",
      appears: "10° above NW",
      disappears: "10° above E",
      startMs: expectedStartMs,
      eligibleUntilMs: expectedStartMs + 6 * 60_000,
    });
  });

  it("selects an in-progress row", () => {
    const html = makeTableHtml([
      ["Wed Dec 02, 6:08 PM", "5 min", "17", "10 above NW", "10 above E"],
    ]);
    const now = new Date(2026, 11, 2, 18, 10, 30, 0).getTime();

    const selected = selectNextSighting(html, now);
    assert.equal(selected?.date, "Wed Dec 02, 6:08 PM");
  });

  it("applies the exact one-minute grace cutoff", () => {
    const html = makeTableHtml([
      ["Wed Dec 02, 6:08 PM", "5 min", "17", "10 above NW", "10 above E"],
    ]);
    // Start 18:08 + 5 min visible = 18:13 + 1 min grace = 18:14:00.000
    const justBeforeCutoff = new Date(2026, 11, 2, 18, 13, 59, 999).getTime();
    const atExactCutoff = new Date(2026, 11, 2, 18, 14, 0, 0).getTime();

    assert.equal(selectNextSighting(html, justBeforeCutoff)?.date, "Wed Dec 02, 6:08 PM");
    assert.equal(selectNextSighting(html, atExactCutoff), null);
  });

  it("skips expired rows and returns null when no row qualifies", () => {
    const html = makeTableHtml([
      ["Wed Dec 02, 6:08 PM", "5 min", "17", "10 above NW", "10 above E"],
      ["Thu Dec 03, 5:20 PM", "3 min", "22", "11 above WNW", "10 above NE"],
    ]);
    const afterAll = new Date(2026, 11, 3, 17, 24, 0, 0).getTime();

    assert.equal(selectNextSighting(html, afterAll), null);
  });

  it("selects the first qualifying row in table order", () => {
    const html = makeTableHtml([
      ["Wed Dec 02, 6:08 PM", "5 min", "17", "10 above NW", "10 above E"],
      ["Thu Dec 03, 5:20 PM", "4 mins", "22", "11 above WNW", "10 above NE"],
      ["Fri Dec 04, 6:10 PM", "6 min", "45", "10 above W", "10 above ENE"],
    ]);
    const now = new Date(2026, 11, 3, 17, 15, 0, 0).getTime();

    const selected = selectNextSighting(html, now);
    assert.equal(selected?.date, "Thu Dec 03, 5:20 PM");
    assert.equal(selected?.visible, "4 mins");
  });

  it("skips malformed dates, weekdays, clocks, and durations", () => {
    const html = makeTableHtml([
      ["Not a date", "5 min", "17", "10 above NW", "10 above E"],
      ["Sat Dec 02, 6:08 PM", "5 min", "17", "10 above NW", "10 above E"], // wrong weekday in 2025/2026/2027
      ["Wed Dec 02, 13:08 PM", "5 min", "17", "10 above NW", "10 above E"], // invalid 12-hour clock
      ["Wed Dec 02, 6:65 PM", "5 min", "17", "10 above NW", "10 above E"], // invalid minute
      ["Wed Dec 02, 6:08 PM", "-2 min", "17", "10 above NW", "10 above E"], // negative duration
      ["Wed Dec 02, 6:08 PM", "soon", "17", "10 above NW", "10 above E"], // invalid duration
      ["Wed Feb 30, 6:08 PM", "5 min", "17", "10 above NW", "10 above E"], // nonexistent calendar date
      ["Wed Dec 02, 6:08 PM", "5 min", "17", "10 above NW", "10 above E"], // valid 2026 row, already expired
      ["Mon Dec 03, 5:20 PM", "4 min", "22", "11 above WNW", "10 above NE"], // wrong weekday for 2026
      ["Fri Dec 04, 6:10 PM", "6 min", "45", "10 above W", "10 above ENE"],
    ]);
    const now = new Date(2026, 11, 3, 12, 0, 0, 0).getTime();

    const selected = selectNextSighting(html, now);
    assert.equal(selected?.date, "Fri Dec 04, 6:10 PM");
  });

  it("handles December-to-January year rollover", () => {
    const html = makeTableHtml([
      ["Wed Dec 30, 6:00 PM", "4 min", "15", "10 above NW", "10 above ENE"],
      ["Thu Dec 31, 6:50 PM", "5 min", "20", "10 above WNW", "12 above NE"],
      ["Fri Jan 01, 5:55 PM", "6 min", "35", "10 above W", "10 above ENE"],
    ]);
    // 2027-01-01 12:00 local: Dec 30 & Dec 31 (2026) are past; Jan 1 (2027, Friday) is upcoming.
    const now = new Date(2027, 0, 1, 12, 0, 0, 0).getTime();

    const selected = selectNextSighting(html, now);
    assert.equal(selected?.date, "Fri Jan 01, 5:55 PM");
  });

  it("handles 12:00 AM and 12:00 PM correctly", () => {
    const html = makeTableHtml([
      ["Wed Dec 02, 12:05 AM", "3 min", "12", "10 above S", "10 above E"],
      ["Wed Dec 02, 12:05 PM", "3 min", "12", "10 above S", "10 above E"],
    ]);
    const now = new Date(2026, 11, 2, 11, 0, 0, 0).getTime();

    const selected = selectNextSighting(html, now);
    assert.equal(selected?.date, "Wed Dec 02, 12:05 PM");
  });

  it("returns null when no table exists", () => {
    assert.equal(selectNextSighting("<div>No table</div>", Date.now()), null);
  });
});

describe("formatCountdown", () => {
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  it("formats days, hours, and minutes when at least one day remains", () => {
    const now = 1_000_000;
    assert.equal(formatCountdown(now + 2 * DAY + 3 * HOUR + 15 * MIN, now), "2d 3h 15m");
    assert.equal(formatCountdown(now + 1 * DAY, now), "1d 0h 0m");
  });

  it("omits days when less than one day remains", () => {
    const now = 1_000_000;
    assert.equal(formatCountdown(now + 23 * HOUR + 59 * MIN, now), "23h 59m");
    assert.equal(formatCountdown(now + 1 * HOUR, now), "1h 0m");
  });

  it("omits days and hours when less than one hour remains", () => {
    const now = 1_000_000;
    assert.equal(formatCountdown(now + 59 * MIN, now), "59m");
    assert.equal(formatCountdown(now + 1 * MIN, now), "1m");
    assert.equal(formatCountdown(now + 30_000, now), "1m");
    assert.equal(formatCountdown(now + 59_995, now), "1m");
  });

  it("returns Now when the pass has started or is in progress", () => {
    const now = 1_000_000;
    assert.equal(formatCountdown(now, now), "Now");
    assert.equal(formatCountdown(now - 2 * MIN, now), "Now");
  });
});

describe("formatSightingDetails", () => {
  it("formats bottom row without timer and removes the word above", () => {
    const formatted = formatSightingDetails({
      date: "Sat Dec 05, 5:22 PM",
      visible: "1 min",
      maxHeight: "10°",
      appears: "10° above WSW",
      disappears: "10° above SW",
      startMs: 1_796_520_120_000,
      eligibleUntilMs: 1_796_520_240_000,
    });

    assert.equal(formatted, "1 min | 10° | 10° WSW | 10° SW");
  });

  it("removes case-insensitive standalone occurrences of above while preserving other words", () => {
    const formatted = formatSightingDetails({
      date: "Wed Dec 02, 6:08 PM",
      visible: "5 min",
      maxHeight: "17°",
      appears: "Above 10° WNW",
      disappears: "10° ABOVE Horizon",
      startMs: 1_796_263_680_000,
      eligibleUntilMs: 1_796_264_040_000,
    });

    assert.equal(formatted, "5 min | 17° | 10° WNW | 10° Horizon");
  });
});

describe("parseSightingTelemetry", () => {
  it("parses standard NASA sighting fields into structured telemetry", () => {
    const telemetry = parseSightingTelemetry({
      date: "Wed Dec 02, 6:08 PM",
      visible: "6 min",
      maxHeight: "68°",
      appears: "10° above WSW",
      disappears: "12° above ENE",
      startMs: 1_796_263_680_000,
      eligibleUntilMs: 1_796_264_100_000,
    });

    assert.deepEqual(telemetry, {
      visibleMinutes: 6,
      maxElevationDeg: 68,
      appearDeg: 10,
      appearDir: "WSW",
      disappearDeg: 12,
      disappearDir: "ENE",
    });
  });

  it("handles singular/plural duration words, lowercase directions, and missing degree symbols", () => {
    const telemetry = parseSightingTelemetry({
      date: "Thu Dec 03, 5:20 PM",
      visible: "1 minute",
      maxHeight: "45",
      appears: "14 wnw",
      disappears: "10° above s",
      startMs: 1_796_347_200_000,
      eligibleUntilMs: 1_796_347_320_000,
    });

    assert.deepEqual(telemetry, {
      visibleMinutes: 1,
      maxElevationDeg: 45,
      appearDeg: 14,
      appearDir: "WNW",
      disappearDeg: 10,
      disappearDir: "S",
    });
  });

  it("falls back safely when fields are malformed", () => {
    const telemetry = parseSightingTelemetry({
      date: "Fri Dec 04, 6:10 PM",
      visible: "unknown",
      maxHeight: "high",
      appears: "horizon",
      disappears: "",
      startMs: 1_796_436_600_000,
      eligibleUntilMs: 1_796_436_720_000,
    });

    assert.deepEqual(telemetry, {
      visibleMinutes: 0,
      maxElevationDeg: 10,
      appearDeg: 10,
      appearDir: "",
      disappearDeg: 10,
      disappearDir: "",
    });
  });
});
