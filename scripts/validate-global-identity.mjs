import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../index.html");
const login = read("../supabase/functions/employee-login/index.ts");
const create = read("../supabase/functions/admin-create-employee/index.ts");
const update = read("../supabase/functions/employee-account-update/index.ts");
const reset = read("../supabase/functions/admin-reset-employee-password/index.ts");
const sql = read("../supabase/tenant-foundation/004_global_username_identity.proposed.sql");
const doc = read("../docs/global-identity-username-contract.md");

const checks = [
  ["employee creation form requires a username", /id="newEmployeeUsername"[^>]*required/.test(app)],
  ["employee creation sends username to the server", /body:\s*\{\s*employee_code,\s*username,\s*full_name,\s*password\s*\}/.test(app)],
  ["login accepts username only", /const username = String\(body\.username \?\? ""\)/.test(login)],
  ["login no longer falls back to employee code", !/body\.employee_code|body\.username\s*\?\?\s*body\.employee_code/.test(login)],
  ["login resolves profile by normalized username", /\.eq\("username", username\)/.test(login)],
  ["login resolves Auth identity by immutable profile UUID", /admin\.auth\.admin\.getUserById\(profile\.id\)/.test(login)],
  ["employee creation stores username in profile", /username,\s*full_name,/.test(create)],
  ["employee creation accepts usernames and removes EMP001-EMP005 cap", /\^\[A-Z0-9_-\]\{3,20\}\$/.test(create) && !/EMP00\[1-5\]/.test(create)],
  ["account update permits owner and employee self-service", /\["owner",\s*"employee"\]\.includes\(profile\.role\)/.test(update)],
  ["database requires username", /alter column username set not null/i.test(sql)],
  ["database enforces global case-insensitive uniqueness", /create unique index profiles_username_global_ci_uidx\s+on public\.profiles \(lower\(username\)\)/i.test(sql)],
  ["database normalizes username changes in a trigger", /create trigger profiles_normalize_username/i.test(sql)],
  ["login and account design keeps auth email private", /keep auth email\/phone private/i.test(doc)],
  ["employee creation enforces uppercase and digit password policy", /!\/\[A-Z\]\/\.test\(password\)/.test(create) && /!\/\[0-9\]\/\.test\(password\)/.test(create)],
  ["admin reset enforces uppercase and digit password policy", /!\/\[A-Z\]\/\.test\(new_password\)/.test(reset) && /!\/\[0-9\]\/\.test\(new_password\)/.test(reset)],
  ["self-service account updates enforce uppercase and digit password policy", /uppercase English letter and a number/i.test(app)],
];

const failed = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"}: ${name}`);
if (failed.length) process.exit(1);
console.log(`Validated ${checks.length} global identity contracts.`);
