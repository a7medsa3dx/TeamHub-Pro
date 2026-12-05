import fs from "node:fs";

const file = "supabase/migrations/20261205100000_add_company_ownership_columns.sql";
const sql = fs.readFileSync(file, "utf8");
const failures = [];
const arrays = [...sql.matchAll(/v_tables\s+text\[\]\s*:=\s*array\[([\s\S]*?)\n\s*\];/gi)];

function namesFromArray(body) {
  return [...body.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
}

if (arrays.length !== 5) {
  failures.push(`Expected 5 synchronized table inventories (add, backfill, constraints, verify, triggers); found ${arrays.length}.`);
}

const inventories = arrays.map((match) => namesFromArray(match[1]));
const expected = inventories[0] ?? [];

if (expected.length !== 53 || new Set(expected).size !== 53) {
  failures.push(`Expected exactly 53 unique company-owned tables; found ${expected.length} entries / ${new Set(expected).size} unique.`);
}

for (let index = 1; index < inventories.length; index += 1) {
  const actual = inventories[index];
  const missing = expected.filter((name) => !actual.includes(name));
  const extra = actual.filter((name) => !expected.includes(name));
  if (missing.length || extra.length || actual.length !== expected.length) {
    failures.push(`Inventory ${index + 1} differs from inventory 1. Missing: ${missing.join(", ") || "none"}; extra: ${extra.join(", ") || "none"}.`);
  }
}

for (const globalTable of [
  "profiles",
  "app_settings",
  "company_settings",
  "employee_chat_preferences",
  "employee_push_subscriptions",
]) {
  if (expected.includes(globalTable)) {
    failures.push(`Global/legacy table ${globalTable} must not be blindly tenant-scoped.`);
  }
}

const required = [
  [/alter table public\.%I add column if not exists company_id uuid/i, "Column-add loop is missing."],
  [/update public\.%I set company_id = \$1 where company_id is null/i, "Backfill must update only rows without company_id."],
  [/foreign key \(company_id\) references public\.companies\(id\) not valid/i, "Company foreign-key creation is missing."],
  [/validate constraint/i, "Company foreign keys must be validated."],
  [/create index if not exists/i, "Company lookup indexes are missing."],
  [/create trigger trg_set_company_id before insert or update/i, "Legacy write guard triggers are missing."],
  [/new\.company_id is distinct from old\.company_id/i, "Updates must not reassign records between companies."],
  [/if v_company_count <> 1 then/i, "Legacy writes must fail closed when more than one company exists."],
];

for (const [pattern, message] of required) {
  if (!pattern.test(sql)) failures.push(message);
}

if (failures.length) {
  console.error("Tenant ownership inventory validation failed:");
  for (const failure of failures) console.error("- " + failure);
  process.exit(1);
}

console.log(`Tenant ownership inventory validation passed: ${expected.length} tables match across all 5 migration loops (static only).`);
