import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const module = { exports: {} };
const source = ts.transpileModule(fs.readFileSync("src/features/admin/report-period.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
new Function("module", "exports", source)(module, module.exports);
const { reportToday, reportDay, resolveReportPeriod, dayInReportPeriod } = module.exports;
let checks = 0;
function test(name, run) { try { run(); checks++; } catch (error) { error.message = name + ": " + error.message; throw error; } }
const range = (preset, today = "2026-12-24") => resolveReportPeriod(preset, "", "", today);
const dates = period => [period.from, period.to];

test("reporting day follows Sao Paulo midnight, not UTC midnight", () => {
  assert.equal(reportToday(new Date("2026-12-24T02:59:59Z")), "2026-12-23");
  assert.equal(reportToday(new Date("2026-12-24T03:00:00Z")), "2026-12-24");
  assert.equal(reportDay("2027-01-01T01:30:00Z"), "2026-12-31");
  assert.equal(reportDay("2026-12-24T23:30:00-05:00"), "2026-12-25");
});
test("timestamps require a declared UTC offset and valid calendar day", () => {
  for (const value of ["", "not a date", "2026-02-30", "2026-02-30T10:00:00Z", "2026-12-24T10:00:00", "2026-12-24T99:00:00Z", "2026-12-24T10:00:00+99:00"]) assert.equal(reportDay(value), null, value);
  assert.equal(reportDay("2026-12-24"), "2026-12-24");
  assert.equal(reportDay("2026-12-24T10:00:00.123+00:00"), "2026-12-24");
});
test("today and yesterday cross calendar years and leap days exactly", () => {
  assert.deepEqual(dates(range("today")), ["2026-12-24", "2026-12-24"]);
  assert.deepEqual(dates(range("yesterday", "2027-01-01")), ["2026-12-31", "2026-12-31"]);
  assert.deepEqual(dates(range("yesterday", "2024-03-01")), ["2024-02-29", "2024-02-29"]);
});
test("weeks are calendar Monday through Sunday, including year rollover", () => {
  assert.deepEqual(dates(range("week")), ["2026-12-21", "2026-12-27"]);
  assert.deepEqual(dates(range("week", "2026-12-21")), ["2026-12-21", "2026-12-27"]);
  assert.deepEqual(dates(range("week", "2026-12-27")), ["2026-12-21", "2026-12-27"]);
  assert.deepEqual(dates(range("week", "2027-01-01")), ["2026-12-28", "2027-01-03"]);
});
test("month ranges cover full calendar months and handle leap years", () => {
  assert.deepEqual(dates(range("month")), ["2026-12-01", "2026-12-31"]);
  assert.deepEqual(dates(range("month", "2024-02-20")), ["2024-02-01", "2024-02-29"]);
  assert.deepEqual(dates(range("month", "2026-02-20")), ["2026-02-01", "2026-02-28"]);
  assert.deepEqual(dates(range("last_month", "2027-01-01")), ["2026-12-01", "2026-12-31"]);
  assert.deepEqual(dates(range("last_month", "2024-03-31")), ["2024-02-01", "2024-02-29"]);
});
test("last30 includes today and exactly 29 preceding civil days", () => {
  assert.deepEqual(dates(range("last30")), ["2026-11-25", "2026-12-24"]);
  const period = range("last30", "2024-03-01");
  assert.deepEqual(dates(period), ["2024-02-01", "2024-03-01"]);
  assert.equal(dayInReportPeriod("2024-01-31", period), false);
  assert.equal(dayInReportPeriod("2024-02-01", period), true);
  assert.equal(dayInReportPeriod("2024-03-01", period), true);
  assert.equal(dayInReportPeriod("2024-03-02", period), false);
});
test("custom ranges include both endpoints and accept a single day", () => {
  assert.deepEqual(dates(resolveReportPeriod("custom", "2024-02-29", "2024-02-29")), ["2024-02-29", "2024-02-29"]);
  const period = resolveReportPeriod("custom", "2026-12-20", "2026-12-24");
  assert.equal(dayInReportPeriod("2026-12-19", period), false);
  assert.equal(dayInReportPeriod("2026-12-20", period), true);
  assert.equal(dayInReportPeriod("2026-12-24", period), true);
  assert.equal(dayInReportPeriod("2026-12-25", period), false);
});
test("invalid, incomplete and reversed custom ranges fail closed", () => {
  for (const pair of [["", ""], ["2026-12-01", ""], ["", "2026-12-31"], ["2026-02-29", "2026-03-01"], ["2026-13-01", "2026-12-31"], ["2026-12-31", "2026-12-01"], ["2026-2-01", "2026-12-01"]]) {
    const period = resolveReportPeriod("custom", ...pair);
    assert.ok(period.error, pair.join(" / "));
    assert.equal(dayInReportPeriod("2026-12-24", period), false);
  }
});
test("all-period queries still exclude malformed days and unknown periods", () => {
  const all = range("all");
  assert.deepEqual(dates(all), [null, null]);
  assert.equal(dayInReportPeriod("2020-01-01", all), true);
  assert.equal(dayInReportPeriod("2030-12-31", all), true);
  assert.equal(dayInReportPeriod("2026-02-30", all), false);
  assert.equal(dayInReportPeriod("", all), false);
  assert.ok(range("not-a-preset").error);
  assert.ok(range("today", "not-a-day").error);
});
test("historical daylight-saving changes do not shift civil ranges", () => {
  assert.equal(reportDay("2018-11-04T02:30:00Z"), "2018-11-03");
  assert.equal(reportDay("2018-11-04T03:30:00Z"), "2018-11-04");
  assert.deepEqual(dates(range("week", "2018-11-04")), ["2018-10-29", "2018-11-04"]);
  assert.deepEqual(dates(range("month", "2018-11-04")), ["2018-11-01", "2018-11-30"]);
});
test("host timezone changes do not alter the same reporting periods", () => {
  const original = process.env.TZ;
  try {
    const baseline = JSON.stringify([range("week", "2027-01-01"), range("last_month", "2027-01-01"), range("last30", "2024-03-01"), reportDay("2027-01-01T01:30:00Z")]);
    for (const zone of ["UTC", "Pacific/Auckland", "America/Los_Angeles"]) {
      process.env.TZ = zone;
      assert.equal(JSON.stringify([range("week", "2027-01-01"), range("last_month", "2027-01-01"), range("last30", "2024-03-01"), reportDay("2027-01-01T01:30:00Z")]), baseline, zone);
    }
  } finally { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; }
});

console.log(`Reporting period checks passed (${checks} scenarios; Sao Paulo civil dates, inclusive ranges, calendar weeks/months, leap days and invalid filters; no network).`);
