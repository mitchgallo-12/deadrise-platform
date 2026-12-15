// USCG parsing. The PSIX responses below are built to the shape the service
// documents (a .NET DataSet serialised inside the SOAP result); they are not
// captured from the live service, which this test never calls.
import { describe, expect, it } from "vitest";
import { mapColumns, mvusRow } from "../src/lib/uscg/mvus";
import { documentLine, parsePsixResponse, psixRecord, searchVessels, soapEnvelope } from "../src/lib/uscg/psix";
import { cleanNumber, normalizeHin, normalizeOfficialNumber } from "../src/lib/uscg/record";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const soap = (op: string, inner: string) =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>` +
  `<${op}Response xmlns="https://cgmix.uscg.mil"><${op}Result>${esc(inner)}</${op}Result></${op}Response></soap:Body></soap:Envelope>`;

const SUMMARY = soap(
  "getVesselSummaryXMLString",
  `<NewDataSet>
     <Table><VesselID>900001</VesselID><VesselName>SAMPLE WIND</VesselName><Identification>0123456</Identification>
       <HIN>SMP-61012-K516</HIN><VesselCallSign></VesselCallSign><StatusLookupName>Active</StatusLookupName>
       <ServiceType>Recreational</ServiceType><CountryLookupName>United States</CountryLookupName>
       <ConstructionCompletedYear>2016</ConstructionCompletedYear></Table>
     <Table><VesselID>900002</VesselID><VesselName>SAMPLE WIND II</VesselName><Identification>7654321</Identification>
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
  it("builds a SOAP request that leaves out empty parameters and escapes values", () => {
    const x = soapEnvelope("getVesselSummaryXMLString", { VesselName: "A & B", HIN: "", VesselID: undefined });
    expect(x).toContain('<getVesselSummaryXMLString xmlns="https://cgmix.uscg.mil"><VesselName>A &amp; B</VesselName></getVesselSummaryXMLString>');
  });

  it("reads every record in the returned data set, keeping leading zeros", () => {
    const rows = parsePsixResponse("getVesselSummaryXMLString", SUMMARY);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ VesselID: "900001", Identification: "0123456", HIN: "SMP-61012-K516" });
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
        { DimensionTypeLookupName: "Overall", LengthInFeet: "64.5" },
        { DimensionTypeLookupName: "Registered", LengthInFeet: "56.40", BreadthInFeet: "18.2", DepthInFeet: "9" },
      ],
      [{ TonnageTypeLookupName: "Gross Tonnage", MeasureOfWeight: "71" }, { TonnageTypeLookupName: "Net Tonnage", MeasureOfWeight: "56" }],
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
