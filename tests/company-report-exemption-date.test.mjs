import {test} from "node:test";
import assert from "node:assert/strict";
import {isReportExemptionDate} from "../platform/company-report-exemption-view.mjs";

test("report exemptions accept only a real calendar day no later than today in Cairo",()=>{
  const today="2026-12-12";
  for(const valid of [today,"2026-12-11","2024-02-29"])assert.equal(isReportExemptionDate(valid,today),true);
  for(const invalid of ["2026-12-13","2026-02-29","2026-04-31","2026-12-02T00:00:00","0000-01-01","",null])
    assert.equal(isReportExemptionDate(invalid,today),false);
});
