// Scratch-DB check for the tenant migrations (never touches Supabase). Run: npm i --no-save @electric-sql/pglite && node tests/tenant-migration-scratch.mjs
import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
const repo=new URL('../supabase/migrations/',import.meta.url).pathname;
const m1=fs.readFileSync(repo+'20261205090000_add_company_membership_foundation.sql','utf8');
const m2=fs.readFileSync(repo+'20261205100000_add_company_ownership_columns.sql','utf8');
const tables=[...m2.matchAll(/^\s+'([a-z_]+)',?$/gm)].map(x=>x[1]);
const uniq=[...new Set(tables)];
console.log('tables in migration:',uniq.length);
if(uniq.length!==53) throw new Error('Expected 53 unique company-owned tables');
const db=new PGlite();
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table public.profiles(id uuid primary key, employee_code text, full_name text, role text, active boolean, job_title text, username text);
create table public.company_settings(id boolean primary key default true, company_name text, address text, latitude double precision, longitude double precision, allowed_radius_m int, grace_minutes int, break_minutes int, timezone text, updated_at timestamptz, work_start time, work_end time, manager_logo_url text, employee_logo_url text);
create table public.fire_log(tbl text);
create function public.fire() returns trigger language plpgsql as $$ begin insert into public.fire_log values (tg_table_name); return new; end $$;
`);
for(const t of uniq){
  await db.exec(`create table public.${t}(id uuid default gen_random_uuid(), updated_at timestamptz default now()); insert into public.${t}(id) values (gen_random_uuid()),(gen_random_uuid());
  create trigger biz before update on public.${t} for each row execute function public.fire();`);
}
await db.exec(`insert into public.profiles values ('00000000-0000-0000-0000-000000000001','EMP001','Owner','owner',true,'CEO','owner1'),('00000000-0000-0000-0000-000000000002','EMP002','Emp','employee',false,'Rep','emp2');
insert into public.company_settings(id,company_name,timezone,allowed_radius_m,grace_minutes,break_minutes) values (true,'WANEES','Africa/Cairo',70,15,60);`);
// Simulate a deliberately disabled business trigger; migration must keep it disabled.
await db.exec("create trigger intentionally_paused before update on public.attendance for each row execute function public.fire(); alter table public.attendance disable trigger intentionally_paused;");
await db.exec(m1); console.log('m1 ok');
await db.exec(m2); console.log('m2 ok');
const q=async s=>(await db.query(s)).rows;
console.log('companies',await q('select slug,display_name from companies'));
console.log('memberships',await q('select employee_code,role,status from company_memberships order by 1'));
console.log('business triggers fired during backfill:',(await q('select count(*)::int c from fire_log'))[0].c);
console.log('rows missing company_id:',(await q(`select count(*)::int c from (${uniq.map(t=>`select 1 from ${t} where company_id is null`).join(' union all ')}) x`))[0].c);
console.log('triggers re-enabled:',(await q(`select count(*)::int c from pg_trigger where tgname='biz' and tgenabled='O'`))[0].c,'/',uniq.length);
console.log('pre-disabled trigger remains disabled:',(await q(`select tgenabled='D' ok from pg_trigger where tgname='intentionally_paused'`))[0].ok);
// legacy trigger works: insert w/o company_id gets tagged
await db.exec(`insert into public.attendance(id) values (gen_random_uuid())`);
console.log('auto-tagged new row:',(await q('select count(*)::int c from attendance where company_id is null'))[0].c===0);
// update fires business trigger after migration (still active)
await db.exec(`update public.attendance set updated_at=now()`);
console.log('biz trigger active after migration:',(await q(`select count(*)::int c from fire_log where tbl='attendance'`))[0].c>0);
// second company -> fail closed
await db.exec(`insert into companies(slug,display_name) values ('other','Other')`);
let failed=false;try{await db.exec(`insert into public.attendance(id) values (gen_random_uuid())`)}catch(e){failed=/paused/.test(e.message)}
console.log('second company blocks legacy writes:',failed);
// membership helper: inactive profile fails; suspended membership fails
await db.exec(`set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001'`);
const cid=(await q(`select id from companies where slug='wanees'`))[0].id;
console.log('owner is_company_member:',(await q(`select public.is_company_member('${cid}') r`))[0].r);
await db.exec(`set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002'`);
console.log('inactive employee is_company_member:',(await q(`select public.is_company_member('${cid}') r`))[0].r);
