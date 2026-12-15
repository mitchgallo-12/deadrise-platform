// USCG parsing. The files in fixtures/psix are real PSIX responses captured on
// 2026-12-15, with search results cut down to a few vessels. The SAMPLE ones
// below are made up in the same shape. The tests never call the live service.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectMvusLayout, mapColumns, mvusRow, splitRecord, VESDOC_COLUMN_COUNT, vesdocRow } from "../src/lib/uscg/mvus";
import { documentLine, fetchVessel, parsePsixResponse, psixHin, psixRecord, psixText, searchVessels, soapEnvelope } from "../src/lib/uscg/psix";
import { cleanDate, cleanNumber, normalizeHin, normalizeOfficialNumber } from "../src/lib/uscg/record";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const soap = (op: string, inner: string) =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>` +
  `<${op}Response xmlns="https://cgmix.uscg.mil"><${op}Result>${esc(inner)}</${op}Result></${op}Response></soap:Body></soap:Envelope>`;

const SUMMARY = soap(
  "getVesselSummaryXMLString",
  `<NewDataSet>
     <Table><VesselId>900001</VesselId><VesselName>SAMPLE WIND</VesselName><Identification>0123456</Identification>
       <HIN>SMP-61012-K516</HIN><VesselCallSign></VesselCallSign><StatusLookupName>Active</StatusLookupName>
       <ServiceType>Recreational</ServiceType><CountryLookupName>United States</CountryLookupName>
       <ConstructionCompletedYear>2016</ConstructionCompletedYear></Table>
     <Table><VesselId>900002</VesselId><VesselName>SAMPLE WIND II</VesselName><Identification>7654321</Identification>
       <HIN>SMP61099A919</HIN><ServiceType>Recreational</ServiceType><ConstructionCompletedYear>2019</ConstructionCompletedYear></Table>
   </NewDataSet>`,
);

describe("normalising keys", () => {
  it("compares HINs without dashes or case", () => {
    expect(normalizeHin("smp-61012 k516")).toBe("SMP61012K516");
    expect(normalizeHin("  ")).toBeNull();
  });
  it("strips prefixes and leading zeros from official numbers", () => {
    expect(normalizeOfficialNumber("ON 0123456")).toBe("123456");
    expect(normalizeOfficialNumber("D1234567")).toBe("1234567");
  });
  it("keeps numbers comparable between imports", () => {
    expect(cleanNumber("61.20")).toBe("61.2");
    expect(cleanNumber("0")).toBeNull();
  });
});

describe("PSIX", () => {
  it("builds a SOAP request that sends blanks, leaves out undefined and escapes values", () => {
    const x = soapEnvelope("getVesselSummaryXMLString", { VesselName: "A & B", HIN: "", VesselID: undefined });
    expect(x).toContain('<getVesselSummaryXMLString xmlns="https://cgmix.uscg.mil"><VesselName>A &amp; B</VesselName><HIN></HIN></getVesselSummaryXMLString>');
  });

  it("reads every record in the returned data set, keeping leading zeros", () => {
    const rows = parsePsixResponse("getVesselSummaryXMLString", SUMMARY);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ VesselId: "900001", Identification: "0123456", HIN: "SMP-61012-K516" });
  });

  it("reads a single record and an empty result", () => {
    const one = soap("getVesselParticularsXMLString", "<NewDataSet><Table><VIN>0123456</VIN></Table></NewDataSet>");
    expect(parsePsixResponse("getVesselParticularsXMLString", one)).toEqual([{ VIN: "0123456" }]);
    expect(parsePsixResponse("getVesselDocumentsXMLString", soap("getVesselDocumentsXMLString", "<NewDataSet />"))).toEqual([]);
  });

  it("raises a SOAP fault", () => {
    const fault = `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault><faultstring>Bad input</faultstring></soap:Fault></soap:Body></soap:Envelope>`;
    expect(() => parsePsixResponse("getVesselSummaryXMLString", fault)).toThrow(/Bad input/);
  });

  it("searches through an injected fetch and sends the SOAPAction", async () => {
    let action = "";
    const fake = (async (_url: string, init: RequestInit) => {
      action = (init.headers as Record<string, string>).SOAPAction;
      return new Response(SUMMARY, { status: 200 });
    }) as unknown as typeof fetch;
    const found = await searchVessels({ name: "SAMPLE WIND" }, fake);
    expect(action).toBe('"https://cgmix.uscg.mil/getVesselSummaryXMLString"');
    expect(found.map((f) => f.vesselId)).toEqual([900001, 900002]);
  });

  it("turns the five answers into one record, trusting the number only when it is labelled official", () => {
    const [summary] = parsePsixResponse("getVesselSummaryXMLString", SUMMARY);
    const rec = psixRecord(
      summary,
      { IdentificationTypeLookupName: "Official Number", VIN: "0123456", ServiceSubType: "Pleasure" },
      [
        { DimensionTypeLookupName: "Deckhouse", LengthInFeet: "30.00", BreadthInFeet: "12", DepthInFeet: "7" },
        { DimensionTypeLookupName: "Hull(Overall) Formal", LengthInFeet: "56.40", BreadthInFeet: "18.2", DepthInFeet: "9" },
      ],
      [
        { TonnageTypeLookupName: "Dead Weight", UnitOfMeasureLookupName: "Ton", MeasureOfWeight: "99" },
        { TonnageTypeLookupName: "Simplified", UnitOfMeasureLookupName: "Short Ton", MeasureOfWeight: "56" },
        { TonnageTypeLookupName: "Simplified", UnitOfMeasureLookupName: "Long Ton", MeasureOfWeight: "71" },
      ],
      [{ TypeLookupName: "Certificate of Documentation", Number: "C-1", IssueDtTm: "2025-03-01T00:00:00-05:00", ExpiredDtTm: "2026-03-31T00:00:00-04:00" }],
    );
    expect(rec).toEqual({
      psix_vessel_id: 900001,
      official_number: "123456",
      hin: "SMP61012K516",
      values: {
        vessel_name: "SAMPLE WIND",
        official_number: "123456",
        hin: "SMP61012K516",
        flag: "United States",
        year_built: "2016",
        service_type: "Recreational",
        service_subtype: "Pleasure",
        status: "Active",
        length_ft: "56.4",
        breadth_ft: "18.2",
        depth_ft: "9",
        gross_tons: "71",
        net_tons: "56",
        document: ["Certificate of Documentation, no. C-1, issued 2025-03-01, expires 2026-03-31"],
      },
    });
    const unlabelled = psixRecord(summary, { IdentificationTypeLookupName: "IMO Number" }, [], [], []);
    expect(unlabelled.official_number).toBeNull();
  });

  it("writes a certificate as one line", () => {
    expect(documentLine({ TypeLookupName: "Certificate of Documentation", OrganizationAbbr: "NVDC" })).toBe(
      "Certificate of Documentation, by NVDC",
    );
  });
});

describe("real PSIX responses", () => {
  const fixture = (f: string) => readFileSync(join(__dirname, "fixtures", "psix", `${f}.xml`), "utf8");
  /** Answers each call from the fixtures and keeps the request bodies. */
  const psix = (file: (op: string) => string) => {
    const bodies: string[] = [];
    const fake = (async (_url: string, init: RequestInit) => {
      const body = String(init.body);
      bodies.push(body);
      return new Response(fixture(file(body.match(/<getVessel(\w+)XMLString/)![1].toLowerCase())), { status: 200 });
    }) as unknown as typeof fetch;
    return { fake, bodies };
  };

  it("gets no result when parameters are missing, so every search sends all eight", async () => {
    expect(parsePsixResponse("getVesselSummaryXMLString", fixture("summary-missing-params"))).toEqual([]);
    const { fake, bodies } = psix(() => "summary-sea-hunter");
    await searchVessels({ name: "SEA HUNTER" }, fake);
    for (const k of ["VesselID", "CallSign", "VIN", "HIN", "Flag", "Service", "BuildYear"]) expect(bodies[0]).toContain(`<${k}></${k}>`);
    expect(bodies[0]).toContain("<VesselName>SEA HUNTER</VesselName>");
  });

  it("never sends a search with nothing in it", async () => {
    const { fake, bodies } = psix(() => "summary-sea-hunter");
    expect(await searchVessels({ officialNumber: "none" }, fake)).toEqual([]);
    expect(bodies).toEqual([]);
  });

  it("reads ids and hull numbers, and drops PSIX filler", async () => {
    const found = await searchVessels({ name: "SEA HUNTER" }, psix(() => "summary-sea-hunter").fake);
    expect(found.map((f) => [f.vesselId, f.name, f.hin, f.callSign])).toEqual([
      [23754, "SEA HUNTER", "GBN50700I900", null],
      [44085, "SEA HUNTER", null, "WL4977"],
      [49899, "SEA HUNTER", null, "WDB6726"],
      [319188, "SEA HUNTER", "SERR1234H889", null],
    ]);
  });

  it("keeps only exact official numbers, and no year 0", async () => {
    const found = await searchVessels({ officialNumber: "01234567" }, psix(() => "summary-1234567").fake);
    expect(found.map((f) => [f.vesselId, f.identification, f.yearBuilt])).toEqual([[510521, "1234567", null]]);
  });

  it("takes the hull's length, not the deckhouse's", async () => {
    const rec = await fetchVessel(23754, psix((op) => `${op}-23754`).fake);
    expect(rec).toEqual({
      psix_vessel_id: 23754,
      official_number: "1109415",
      hin: "GBN50700I900",
      values: {
        vessel_name: "SEA HUNTER",
        official_number: "1109415",
        hin: "GBN50700I900",
        flag: "UNITED STATES",
        year_built: "1999",
        service_type: "Recreational",
        service_subtype: "General",
        status: "Active",
        length_ft: "50",
        breadth_ft: "14",
        depth_ft: "4",
        gross_tons: "42",
        net_tons: "38",
      },
    });
  }, 15_000);

  it("reads an older record, with its certificate dates", async () => {
    const rec = await fetchVessel(44085, psix((op) => `${op}-44085`).fake);
    expect(rec?.hin).toBeNull();
    expect(rec?.values).toMatchObject({ vessel_name: "SEA HUNTER", length_ft: "39.5", breadth_ft: "12.7", depth_ft: "5.6", gross_tons: "16", net_tons: "12" });
    expect(rec?.values.document).toEqual([
      "Certificate of Inspection, no. 1191509, issued 1989-07-11, expires 1991-07-11",
      "Certificate of Inspection - Amended, no. 1191509, issued 1989-07-11, expires 1991-07-11",
    ]);
  }, 15_000);

  it("only takes a maker's hull number that is shaped like a HIN", () => {
    expect(psixHin({ ManufacturerHullNumber: "GBN-50700-I900" })).toBe("GBN50700I900");
    expect(psixHin({ ManufacturerHullNumber: "758" })).toBeNull();
    expect(psixHin({ ManufacturerHullNumber: "123456789012" })).toBeNull();
    expect(psixHin({ HIN: "N/A" })).toBeNull();
    expect(psixText("SEA HUNTER        *")).toBe("SEA HUNTER");
  });

  it("reads the date forms PSIX and MVUS use", () => {
    expect(cleanDate("July 11,1989")).toBe("1989-07-11");
    expect(cleanDate("March 1, 2024")).toBe("2024-03-01");
    expect(cleanDate("3/1/2024")).toBe("2024-03-01");
    expect(cleanDate("2024-03-01T00:00:00-05:00")).toBe("2024-03-01");
    expect(cleanDate("N/A")).toBeNull();
  });
});

describe("MVUS file", () => {
  const head = ["Vessel Number", "Vessel Name", "HIN", "Builder", "Year Built", "Registered Length", "Hailing Port City", "Hailing Port State", "Managing Owner Name", "Address Line 1", "Owner City", "Service Type"];
  const row = (o: Record<string, string>) => head.map((h) => o[h] ?? "");

  it("reads known headings and never an address column, even when mapped by hand", () => {
    const { used, ignored } = mapColumns(head, { "Address Line 1": "managing_owner" });
    expect(used.map((c) => c.field)).toEqual([
      "official_number", "vessel_name", "hin", "builder", "year_built", "length_ft", "hailing_port", "hailing_port", "managing_owner", "service_type",
    ]);
    expect(ignored).toEqual(["Address Line 1", "Owner City"]);
  });

  it("refuses a file without an official number column", () => {
    expect(() => mapColumns(["Name", "Length"])).toThrow(/official number/);
  });

  it("filters to the Carolina boats asked for and joins the hailing port", () => {
    const { used } = mapColumns(head);
    const nc = row({ "Vessel Number": "0123456", "Vessel Name": "SAMPLE WIND", HIN: "smp-61012-k516", Builder: "Sample Boatworks", "Year Built": "2016", "Registered Length": "56.4", "Hailing Port City": "WANCHESE", "Hailing Port State": "NC", "Managing Owner Name": "SAMPLE HOLDINGS LLC", "Address Line 1": "1 Main St", "Service Type": "Recreational" });
    const fl = row({ "Vessel Number": "7654321", "Registered Length": "58", "Hailing Port City": "MIAMI", "Hailing Port State": "FL" });
    const filter = { states: ["NC", "SC"], minLength: 35 };
    expect(mvusRow(fl, used, filter)).toBeNull();
    const rec = mvusRow(nc, used, filter)!;
    expect(rec.official_number).toBe("123456");
    expect(rec.values).toMatchObject({ hailing_port: "WANCHESE, NC", hin: "SMP61012K516", length_ft: "56.4", managing_owner: "SAMPLE HOLDINGS LLC" });
    expect(JSON.stringify(rec)).not.toContain("Main St");
  });
});

describe("MVUS vesdoc layout (no heading row)", () => {
  const sample = readFileSync(join(__dirname, "..", "samples", "mvus-vesdoc-sample.txt"), "latin1");

  /** Reassemble records the way the import script does, across line breaks inside quotes. */
  function records(text: string) {
    const lines = text.split(/\r?\n/);
    const layout = detectMvusLayout(lines[0]);
    const out: string[][] = [];
    let pending = "";
    for (const line of lines) {
      const t = pending ? `${pending}\n${line}` : line;
      if (!t.trim()) continue;
      const cells = splitRecord(t, layout.delimiter);
      if (!cells) pending = t;
      else {
        pending = "";
        out.push(cells);
      }
    }
    return { layout, out };
  }

  it("recognises the layout and keeps a record whole across a line break", () => {
    const { layout, out } = records(sample);
    expect(layout.kind).toBe("vesdoc");
    expect(out).toHaveLength(3);
    expect(out.every((r) => r.length === VESDOC_COLUMN_COUNT)).toBe(true);
    expect(out[1][1]).toBe("TIDE, TOO");
  });

  it("refuses a headerless file whose column count has changed", () => {
    expect(() => detectMvusLayout('"1","A","","1234"')).toThrow(/78/);
  });

  it("still treats a tab file with headings as before", () => {
    expect(detectMvusLayout("Vessel Number\tVessel Name").kind).toBe("headings");
  });

  it("reads the fields we keep and nothing from the owner address", () => {
    const { out } = records(sample);
    const rec = vesdocRow(out[0])!;
    expect(rec).toMatchObject({ psix_vessel_id: 900001, official_number: "900001", hin: "SMP61012K516" });
    expect(rec.values).toMatchObject({
      vessel_name: "SAMPLE WIND", call_sign: "WDA1234", builder: "SAMPLE BOATWORKS INC", year_built: "2016",
      length_ft: "56.4", breadth_ft: "17.1", depth_ft: "8.9", gross_tons: "62", net_tons: "49",
      hailing_port: "WANCHESE, NC", place_built: "WANCHESE, NC", hull_material: "FRP (Fiberglass)",
      service_type: "Recreational", flag: "US", managing_owner: "SAMPLE HOLDINGS LLC",
    });
    expect(JSON.stringify(rec)).not.toMatch(/Sample Street|SAMPLE TOWN/);
  });

  it("drops placeholders and falls back to the completion builder and a HIN-shaped hull number", () => {
    const { out } = records(sample);
    const rec = vesdocRow(out[1])!;
    expect(rec.hin).toBe("SMP54007B020");
    expect(rec.values.builder).toBe("SAMPLE CUSTOM YACHTS");
    expect(rec.values).not.toHaveProperty("call_sign");
    expect(rec.values).not.toHaveProperty("year_built");
    expect(rec.values).not.toHaveProperty("place_built");
    expect(JSON.stringify(rec)).not.toContain("Line two");
  });

  it("ignores a builder's own hull number and applies the filters", () => {
    const { out } = records(sample);
    expect(vesdocRow(out[2])!.hin).toBeNull();
    expect(vesdocRow(out[2], { states: ["NC"] })).toBeNull();
    expect(vesdocRow(out[0], { states: ["NC"], builders: ["sample boatworks"], minLength: 50 })).not.toBeNull();
  });
});
