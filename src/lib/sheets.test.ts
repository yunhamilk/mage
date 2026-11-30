import { describe, expect, it } from "vitest";
import {
  SheetError,
  cellApiUrl,
  cellDataUrl,
  cellLabel,
  firstCsvField,
  parseCellRef,
  parseSheetLink,
  readApiAnswer,
  readCellAnswer,
  sheetEditUrl,
  tabTitle,
} from "./sheets.ts";

const ID = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms";

describe("Google Sheets links and cells", () => {
  it("reads spreadsheet links, with the tab when there is one", () => {
    expect(parseSheetLink(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`)).toEqual({ id: ID, gid: "0" });
    expect(parseSheetLink(`https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing`)).toEqual({ id: ID });
    expect(parseSheetLink(`docs.google.com/spreadsheets/d/${ID}/edit?gid=123#gid=123`)).toEqual({ id: ID, gid: "123" });
    expect(parseSheetLink(ID)).toEqual({ id: ID });
    expect(parseSheetLink(`https://docs.google.com/document/d/${ID}/edit`)).toBeNull();
    expect(parseSheetLink(`https://evil.example/spreadsheets/d/${ID}/edit`)).toBeNull();
    expect(parseSheetLink("not a link")).toBeNull();
  });

  it("reads cells, with or without a tab name", () => {
    expect(parseCellRef("b2")).toEqual({ cell: "B2" });
    expect(parseCellRef("$C$10")).toEqual({ cell: "C10" });
    expect(parseCellRef("Budget!A1")).toEqual({ sheet: "Budget", cell: "A1" });
    expect(parseCellRef("'Q1 numbers'!D4")).toEqual({ sheet: "Q1 numbers", cell: "D4" });
    expect(parseCellRef("'Bob''s'!A1")).toEqual({ sheet: "Bob's", cell: "A1" });
    expect(parseCellRef("A1:B2")).toBeNull();
    expect(parseCellRef("hello")).toBeNull();
    expect(cellLabel({ sheet: "Q1 numbers", cell: "D4" })).toBe("'Q1 numbers'!D4");
    expect(cellLabel({ sheet: "Budget", cell: "A1" })).toBe("Budget!A1");
  });

  it("builds the addresses to show and to read", () => {
    expect(sheetEditUrl({ id: ID, gid: "5" })).toBe(`https://docs.google.com/spreadsheets/d/${ID}/edit?rm=minimal#gid=5`);
    expect(sheetEditUrl({ id: ID }, true)).toBe(`https://docs.google.com/spreadsheets/d/${ID}/edit`);
    expect(cellDataUrl({ id: ID, gid: "5" }, { cell: "B2" })).toBe(
      `https://docs.google.com/spreadsheets/d/${ID}/gviz/tq?tqx=out%3Acsv&headers=0&range=B2&gid=5`,
    );
    expect(cellDataUrl({ id: ID, gid: "5" }, { sheet: "Q1 numbers", cell: "B2" })).toContain("sheet=Q1+numbers");
  });

  it("reads Google's answer, and explains problems", () => {
    expect(readCellAnswer(200, "text/csv", '"Female"\n')).toBe("Female");
    expect(readCellAnswer(200, "text/csv", '"$1,250.00"')).toBe("$1,250.00");
    expect(readCellAnswer(200, "text/csv", "")).toBe("");
    const bad = '{"version":"0.6","status":"error","errors":[{"reason":"invalid_range","message":"INVALID_RANGE"}]}';
    expect(() => readCellAnswer(200, "text/csv", bad)).toThrow("isn't in the sheet");
    expect(() => readCellAnswer(200, "text/html", "<html>Sign in</html>")).toThrow(/Anyone with the link/);
    expect(() => readCellAnswer(404, "text/html", "")).toThrow(SheetError);
    expect(firstCsvField('"She said ""hi"", twice",x')).toBe('She said "hi", twice');
    expect(firstCsvField("42,7")).toBe("42");
  });

  it("reads cells through the Google Sheets API when connected", () => {
    expect(cellApiUrl({ id: ID }, { cell: "B2" })).toBe(
      `https://sheets.googleapis.com/v4/spreadsheets/${ID}/values/B2?valueRenderOption=FORMATTED_VALUE`,
    );
    expect(cellApiUrl({ id: ID, gid: "7" }, { cell: "B2" }, "Q1 numbers")).toContain(`/values/${encodeURIComponent("'Q1 numbers'!B2")}?`);
    expect(cellApiUrl({ id: ID }, { sheet: "Bob's", cell: "A1" })).toContain(encodeURIComponent("'Bob''s'!A1"));
    expect(tabTitle('{"sheets":[{"properties":{"sheetId":0,"title":"Main"}},{"properties":{"sheetId":7,"title":"Q1 numbers"}}]}', "7")).toBe(
      "Q1 numbers",
    );
    expect(readApiAnswer(200, '{"range":"Main!B2","values":[["$1,250.00"]]}')).toBe("$1,250.00");
    expect(readApiAnswer(200, '{"range":"Main!B2"}')).toBe("");
    expect(() => readApiAnswer(401, "")).toThrow(/Reconnect/);
    expect(() => readApiAnswer(403, '{"error":{"status":"PERMISSION_DENIED","message":"Google Sheets API has not been used in project 1"}}')).toThrow(
      /turned off/,
    );
    expect(() => readApiAnswer(403, '{"error":{"status":"PERMISSION_DENIED"}}')).toThrow(/can't open this sheet/);
    expect(() => readApiAnswer(400, "")).toThrow(/isn't in the sheet/);
    let code = "";
    try {
      readCellAnswer(200, "text/html", "<html>");
    } catch (e) {
      code = (e as SheetError).code;
    }
    expect(code).toBe("not-shared");
  });
});
