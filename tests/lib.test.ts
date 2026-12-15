import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hullForm } from "../src/lib/forms";
import { LOAD_CONDITIONS, displacementFootnote, formatDisplacement } from "../src/lib/hullWeight";
import { parseBrokerCsv, parseDate, parseLength, parseMoney } from "../src/lib/brokerCsv";
import { lengthBand } from "../src/lib/segments";
import { confidenceFor, formatUsd, hoursLadder, valueRange } from "../src/lib/valuation";

describe("value ranges", () => {
  it("withholds a range below five sales", () => {
    expect(valueRange([1, 2, 3, 4].map((n) => n * 1e6))).toMatchObject({ count: 4, confidence: "insufficient", median: null });
  });

  it("matches the database's percentile figures", () => {
    // Same five sales as the database test: median 3.0M, quartiles 2.9M and 3.2M.
    const r = valueRange([2_700_000, 2_900_000, 3_000_000, 3_200_000, 3_400_000]);
    expect(r).toEqual({ count: 5, confidence: "low", p25: 2_900_000, median: 3_000_000, p75: 3_200_000 });
  });

  it("labels confidence by the number of sales", () => {
    expect([4, 5, 14, 15, 29, 30].map(confidenceFor)).toEqual([
      "insufficient", "low", "low", "medium", "medium", "high",
    ]);
  });
});

describe("engine-hours ladder", () => {
  it("needs eight sales", () => {
    expect(hoursLadder(Array.from({ length: 7 }, (_, i) => ({ engineHours: i * 100, price: 1e6 })))).toBeNull();
  });

  it("recovers a clean slope", () => {
    // Value falls $300,000 per 1,000 hours from $3.5M new.
    const sales = [200, 600, 900, 1300, 1700, 2100, 2600, 3000].map((h) => ({
      engineHours: h,
      price: 3_500_000 - 300 * h,
    }));
    const l = hoursLadder(sales, [1000, 2000])!;
    expect(l.per1000Hours).toBe(-300_000);
    expect(l.rungs).toEqual([
      { hours: 1000, value: 3_200_000 },
      { hours: 2000, value: 2_900_000 },
    ]);
  });
});

describe("segments", () => {
  it("bands lengths the same way as the database", () => {
    expect([34.9, 35, 45.9, 46, 55.9, 56, 65.9, 66].map(lengthBand)).toEqual([
      "under 35 ft", "35–45 ft", "35–45 ft", "46–55 ft", "46–55 ft", "56–65 ft", "56–65 ft", "66 ft and up",
    ]);
  });
});

describe("broker spreadsheet import", () => {
  it("cleans up money, dates and lengths", () => {
    expect(["$1,240,000", "1.24M", "1240k", "3,180,000 USD", "abc"].map(parseMoney)).toEqual([
      1_240_000, 1_240_000, 1_240_000, 3_180_000, null,
    ]);
    expect(["2026-10-14", "10/14/2026", "10/14/26", "2/30/2026", "Oct 14"].map(parseDate)).toEqual([
      "2026-10-14", "2026-10-14", "2026-10-14", null, null,
    ]);
    expect(["61", "61'", "61 ft", "61' 6\"", "sixty"].map(parseLength)).toEqual([61, 61, 61, 61.5, null]);
  });

  it("reads a broker's own column names and reports bad rows by line", () => {
    const csv = [
      "Close Date,Sold Price,LOA,Year Built,Style,Builder,Engine Hours,Notes",
      "10/14/2026,\"$1,240,000\",54',2009,Express,Sample Yard,\"3,860\",clean",
      "2026-07-02,3.18M,61 ft,2016,Sportfish,,2140,",
      "13/01/2026,$900k,46,2012,convertible,,,",
      "2026-03-03,$2.1M,58,2012,trawler,,,",
    ].join("\n");
    const r = parseBrokerCsv(csv);
    expect(r.unknownColumns).toEqual(["Notes"]);
    expect(r.rows).toEqual([
      {
        sold_on: "2026-10-14", price_usd: 1_240_000, length_ft: 54, year: 2009, hull_type: "express",
        builder_name: "Sample Yard", engine_hours: 3860, verification: "broker_reported",
      },
      {
        sold_on: "2026-07-02", price_usd: 3_180_000, length_ft: 61, year: 2016, hull_type: "convertible",
        builder_name: null, engine_hours: 2140, verification: "broker_reported",
      },
    ]);
    expect(r.errors).toEqual([
      { line: 4, message: 'date "13/01/2026" not understood' },
      { line: 5, message: 'type "trawler" not understood' },
    ]);
  });

  it("reads the sample file in the repository cleanly", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const r = parseBrokerCsv(readFileSync(join(__dirname, "..", "samples", "broker-sales-sample.csv"), "utf8"));
    expect(r.errors).toEqual([]);
    expect(r.rows).toHaveLength(6);
  });

  it("refuses a file without the required columns", () => {
    const r = parseBrokerCsv("Boat,Price\nSecond Wind,3000000");
    expect(r.rows).toHaveLength(0);
    expect(r.errors[0].message).toMatch(/Missing columns: sold_on, length_ft, year/);
  });
});

describe("money format", () => {
  it("shows millions and dollars", () => {
    expect([3_180_000, 14_800, null].map(formatUsd)).toEqual(["$3.18M", "$14,800", "–"]);
  });
});

describe("hull weight", () => {
  const base = {
    name: "Sample", hull_type: "convertible", length_ft: "61", year: "2016", engine_make: "", engine_model: "",
    engine_count: "2", equipment: "", hin: "", builder_hull_no: "", home_port: "",
  };

  it("is optional", () => {
    const r = hullForm.parse(base);
    expect(r).toMatchObject({ displacement_lb: null, displacement_condition: null, displacement_source: null });
  });

  it("saves a weight with no stated load as unknown", () => {
    const r = hullForm.parse({ ...base, displacement_lb: "68,500", displacement_condition: "" });
    expect(r).toMatchObject({ displacement_lb: 68_500, displacement_condition: "unknown", displacement_source: null });
  });

  it("drops a load or source given without a weight", () => {
    const r = hullForm.parse({ ...base, displacement_lb: "", displacement_condition: "dry", displacement_source: "Spec sheet" });
    expect(r).toMatchObject({ displacement_lb: null, displacement_condition: null, displacement_source: null });
  });

  it("rejects fractions and tiny figures", () => {
    expect(hullForm.safeParse({ ...base, displacement_lb: "68500.5" }).success).toBe(false);
    expect(hullForm.safeParse({ ...base, displacement_lb: "68" }).success).toBe(false);
  });

  it("formats with an asterisk and a footnote naming the load", () => {
    const h = { displacement_lb: 68_500, displacement_condition: "half load" as const, displacement_source: "Builder spec sheet, 2016." };
    expect(formatDisplacement(h)).toBe("68,500 lb*");
    expect(displacementFootnote(h)).toBe(
      "*Displacement as stated by the builder, at half load, with fuel and water tanks half full. Builders differ in what each load includes. Source: Builder spec sheet, 2016.",
    );
    expect(displacementFootnote({ ...h, displacement_condition: "unknown", displacement_source: null })).toContain("load condition not stated");
    expect(formatDisplacement({ displacement_lb: null, displacement_condition: null, displacement_source: null })).toBeNull();
  });

  it("lists the same load conditions as the database", () => {
    const sql = readFileSync(join(__dirname, "..", "supabase", "migrations", "20261215040000_hull_weight.sql"), "utf8");
    const values = [...sql.match(/load_condition as enum \(([^)]*)\)/)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(values).toEqual([...LOAD_CONDITIONS]);
  });
});
