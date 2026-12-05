// Scratch PostgreSQL validation for tenant RLS, session-scoped company selection,
// and professional search. Never connects to Supabase.
// Run: npm i --no-save @electric-sql/pglite @electric-sql/pglite-contrib && node tests/tenant-rls-search-scratch.mjs
import {PGlite} from '@electric-sql/pglite';
import {pg_trgm} from '@electric-sql/pglite/contrib/pg_trgm';
import fs from 'node:fs';
const migrations=new URL('../supabase/migrations/',import.meta.url).pathname;
const read=n=>fs.readFileSync(migrations+n,'utf8');
const m1=read('20261205090000_add_company_membership_foundation.sql');
const m2=read('20261205100000_add_company_ownership_columns.sql');
const m3=read('20261205110000_add_tenant_restrictive_policies.sql');
const m4=read('20261205120000_add_professional_profiles_and_search.sql');
const m5=read('20261205130000_cutover_core_configuration_policies.sql');
const m6=read('20261205140000_cutover_workforce_self_service_policies.sql');
const names=[...m2.matchAll(/^\s+'([a-z_]+)',?$/gm)].map(x=>x[1]);
const tables=[...new Set(names)];
if(tables.length!==53) throw new Error('Expected 53 tenant-owned tables; got '+tables.length);
const db=new PGlite({extensions:{pg_trgm}});
await db.exec('create schema extensions');
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth;
create table auth.sessions(id uuid primary key, user_id uuid not null);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
create table public.profiles(id uuid primary key, employee_code text, full_name text, role text, active boolean, job_title text, username text);
create table public.company_settings(id boolean primary key default true, company_name text, address text, latitude double precision, longitude double precision, allowed_radius_m int, grace_minutes int, break_minutes int, timezone text, updated_at timestamptz, work_start time, work_end time, manager_logo_url text, employee_logo_url text);
create table public.fire_log(tbl text);
create function public.fire() returns trigger language plpgsql as $$ begin insert into public.fire_log values (tg_table_name); return new; end $$;
`);
for(const t of tables){
 await db.exec(`create table public.${t}(id uuid default gen_random_uuid(), updated_at timestamptz default now());
 insert into public.${t}(id) values (gen_random_uuid()),(gen_random_uuid());
 create trigger biz before update on public.${t} for each row execute function public.fire();`);
}
await db.exec(`alter table public.ad_campaigns add column status text;
alter table public.application_types add column active boolean;
alter table public.work_schedules add column employee_id uuid;`);
await db.exec(`alter table public.attendance add column employee_id uuid;
alter table public.monthly_employee_targets add column employee_id uuid;
alter table public.employee_leave_settings add column employee_id uuid;
alter table public.employee_days_off add column employee_id uuid;
alter table public.employee_deductions add column employee_id uuid;
alter table public.employee_deduction_notifications add column employee_id uuid;
alter table public.employee_work_schedules add column employee_id uuid;`);
const U={
 ownerA:'00000000-0000-0000-0000-000000000001',
 empA:'00000000-0000-0000-0000-000000000002',
 inactive:'00000000-0000-0000-0000-000000000003',
 empB:'00000000-0000-0000-0000-000000000004',
 multi:'00000000-0000-0000-0000-000000000005'
};
const SID={
 ownerA:'10000000-0000-0000-0000-000000000001',
 empA:'10000000-0000-0000-0000-000000000002',
 inactive:'10000000-0000-0000-0000-000000000003',
 empB:'10000000-0000-0000-0000-000000000004',
 multi:'10000000-0000-0000-0000-000000000005'
};
await db.exec(`insert into auth.sessions(id,user_id) values
('${SID.ownerA}','${U.ownerA}'),('${SID.empA}','${U.empA}'),
('${SID.inactive}','${U.inactive}'),('${SID.empB}','${U.empB}'),
('${SID.multi}','${U.multi}')`);
await db.exec(`
insert into public.profiles values
('${U.ownerA}','EMP001','Ahmed Mohamed Owner','owner',true,'CEO','ahmedowner'),
('${U.empA}','EMP002','Mohamed Tarek','employee',true,'Rep','mtarek'),
('${U.inactive}','EMP003','Inactive Person','employee',false,'Rep','inactive'),
('${U.empB}','EMP004','B Employee','employee',false,'Rep','bemployee'),
('${U.multi}','EMP005','Multi Member','employee',true,'Rep','multimember');
insert into public.company_settings(id,company_name,timezone,allowed_radius_m,grace_minutes,break_minutes)
values (true,'WANEES','Africa/Cairo',70,15,60);
grant usage on schema public, auth, extensions to authenticated, anon;
grant execute on function auth.uid(), auth.jwt() to authenticated, anon;
`);
await db.exec(m1); console.log('foundation migration: PASS');
await db.exec(m2); console.log('ownership migration: PASS');
await db.exec('grant insert on public.fire_log to authenticated');
await db.exec(`create policy employee_mark_own_deduction_notifications on public.employee_deduction_notifications
for update to authenticated using (employee_id=(select auth.uid()))
with check (employee_id=(select auth.uid()));`);
await db.exec(`create policy "employees read open campaign" on public.ad_campaigns for select to authenticated using (status='open');
create policy "employees read active application types" on public.application_types for select to authenticated using (active is true);
create policy "Employees read company targets" on public.monthly_company_targets for select to authenticated using (true);`);
await db.exec(`grant all on public.ad_campaigns, public.application_types,
public.attendance_deduction_settings, public.daily_report_deduction_settings,
public.monthly_company_targets, public.work_schedules, public.attendance,
public.monthly_employee_targets, public.employee_leave_settings, public.employee_days_off,
public.employee_deductions, public.employee_deduction_notifications,
public.employee_work_schedules to authenticated;`);
const q=async sql=>(await db.query(sql)).rows;
const ok=(label,condition)=>{console.log((condition?'PASS ':'FAIL ')+label);if(!condition)process.exitCode=1;};
const as=async(uid,sid,fn)=>{
 await db.exec(`set request.jwt.claim.sub='${uid}'; set request.jwt.claims='{"sub":"${uid}","session_id":"${sid}"}'; set role authenticated`);
 try{return await fn();}finally{await db.exec('reset role');}
};
// Legacy single-company write still gets tagged before the second company exists.
for(const t of ['employee_customers']){
 await db.exec(`alter table public.${t} enable row level security;
 create policy legacy_all on public.${t} for all to authenticated using (true) with check (true);
 grant all on public.${t} to authenticated;`);
}
await as(U.empA,SID.empA,()=>db.exec('insert into attendance(id) values (gen_random_uuid())'));
ok('legacy write is tagged to the only company',(await q('select count(*)::int n from attendance where company_id is null'))[0].n===0);
const companyA=(await q("select id from companies where slug='wanees'"))[0].id;
await db.exec(`update companies set visibility='public' where id='${companyA}'; update profiles set active=true where id='${U.empB}';`);
await db.exec(`update attendance set employee_id='${U.empA}';
update attendance set employee_id='${U.ownerA}' where id=(select id from attendance order by id limit 1);
update monthly_employee_targets set employee_id='${U.ownerA}' where id=(select id from monthly_employee_targets order by id limit 1);
update monthly_employee_targets set employee_id='${U.empA}' where id=(select id from monthly_employee_targets order by id offset 1 limit 1);
update employee_leave_settings set employee_id='${U.ownerA}' where id=(select id from employee_leave_settings order by id limit 1);
update employee_leave_settings set employee_id='${U.empA}' where id=(select id from employee_leave_settings order by id offset 1 limit 1);
update employee_days_off set employee_id='${U.ownerA}' where id=(select id from employee_days_off order by id limit 1);
update employee_days_off set employee_id='${U.empA}' where id=(select id from employee_days_off order by id offset 1 limit 1);
update employee_deductions set employee_id='${U.ownerA}' where id=(select id from employee_deductions order by id limit 1);
update employee_deductions set employee_id='${U.empA}' where id=(select id from employee_deductions order by id offset 1 limit 1);
update employee_deduction_notifications set employee_id='${U.ownerA}' where id=(select id from employee_deduction_notifications order by id limit 1);
update employee_deduction_notifications set employee_id='${U.empA}' where id=(select id from employee_deduction_notifications order by id offset 1 limit 1);
update employee_work_schedules set employee_id='${U.ownerA}' where id=(select id from employee_work_schedules order by id limit 1);
update employee_work_schedules set employee_id='${U.empA}' where id=(select id from employee_work_schedules order by id offset 1 limit 1);`);
await db.exec(`update ad_campaigns set status='closed' where id=(select id from ad_campaigns order by id limit 1);
update ad_campaigns set status='open' where id=(select id from ad_campaigns order by id offset 1 limit 1);
update application_types set active=false where id=(select id from application_types order by id limit 1);
update application_types set active=true where id=(select id from application_types order by id offset 1 limit 1);
update work_schedules set employee_id='${U.ownerA}' where id=(select id from work_schedules order by id limit 1);
update work_schedules set employee_id='${U.empA}' where id=(select id from work_schedules order by id offset 1 limit 1);`);
await db.exec(`update profiles set role='employee' where id='${U.ownerA}';
update profiles set role='owner' where id='${U.empB}';`);
await db.exec(`update company_memberships set role='owner' where profile_id='${U.multi}' and company_id='${companyA}'`);
const companyB='20000000-0000-0000-0000-000000000002';
await db.exec(`insert into companies(id,slug,display_name,visibility,status) values ('${companyB}','company-b','Company B','public','active');
insert into company_memberships(company_id,profile_id,employee_code,role,status)
values ('${companyB}','${U.empB}','B004','employee','active'),
       ('${companyB}','${U.multi}','B005','owner','active');
insert into company_settings_v2(company_id,address,timezone,allowed_radius_m,grace_minutes,break_minutes)
values ('${companyB}','Company B address','Africa/Cairo',70,15,60);
-- Seed representative tenant-B rows with the compatibility triggers paused.
alter table public.ad_campaigns disable trigger trg_set_company_id;
insert into public.ad_campaigns(company_id,status) values ('${companyB}','open'),('${companyB}','closed');
alter table public.ad_campaigns enable trigger trg_set_company_id;
alter table public.application_types disable trigger trg_set_company_id;
insert into public.application_types(company_id,active) values ('${companyB}',true),('${companyB}',false);
alter table public.application_types enable trigger trg_set_company_id;
alter table public.attendance_deduction_settings disable trigger trg_set_company_id;
insert into public.attendance_deduction_settings(company_id) values ('${companyB}');
alter table public.attendance_deduction_settings enable trigger trg_set_company_id;
alter table public.daily_report_deduction_settings disable trigger trg_set_company_id;
insert into public.daily_report_deduction_settings(company_id) values ('${companyB}');
alter table public.daily_report_deduction_settings enable trigger trg_set_company_id;
alter table public.monthly_company_targets disable trigger trg_set_company_id;
insert into public.monthly_company_targets(company_id) values ('${companyB}');
alter table public.monthly_company_targets enable trigger trg_set_company_id;
alter table public.work_schedules disable trigger trg_set_company_id;
insert into public.work_schedules(company_id,employee_id) values ('${companyB}','${U.empB}'),('${companyB}','${U.ownerA}');
alter table public.work_schedules enable trigger trg_set_company_id;
alter table public.monthly_employee_targets disable trigger trg_set_company_id;
insert into public.monthly_employee_targets(company_id,employee_id) values ('${companyB}','${U.empB}'),('${companyB}','${U.ownerA}');
alter table public.monthly_employee_targets enable trigger trg_set_company_id;
alter table public.employee_leave_settings disable trigger trg_set_company_id;
insert into public.employee_leave_settings(company_id,employee_id) values ('${companyB}','${U.empB}'),('${companyB}','${U.ownerA}');
alter table public.employee_leave_settings enable trigger trg_set_company_id;
alter table public.employee_days_off disable trigger trg_set_company_id;
insert into public.employee_days_off(company_id,employee_id) values ('${companyB}','${U.empB}'),('${companyB}','${U.ownerA}');
alter table public.employee_days_off enable trigger trg_set_company_id;
alter table public.employee_deductions disable trigger trg_set_company_id;
insert into public.employee_deductions(company_id,employee_id) values ('${companyB}','${U.empB}'),('${companyB}','${U.ownerA}');
alter table public.employee_deductions enable trigger trg_set_company_id;
alter table public.employee_deduction_notifications disable trigger trg_set_company_id;
insert into public.employee_deduction_notifications(company_id,employee_id) values ('${companyB}','${U.empB}'),('${companyB}','${U.ownerA}');
alter table public.employee_deduction_notifications enable trigger trg_set_company_id;
alter table public.employee_work_schedules disable trigger trg_set_company_id;
insert into public.employee_work_schedules(company_id,employee_id) values ('${companyB}','${U.empB}'),('${companyB}','${U.ownerA}');
alter table public.employee_work_schedules enable trigger trg_set_company_id;
-- Add a legacy permissive anon policy to prove the restrictive tenant policy
-- also applies to anon and cannot be OR-bypassed.
grant usage on schema public to anon;
grant select on public.attendance to anon;
create policy legacy_anon_read on public.attendance for select to anon using (true);
-- Seed a Company B row as migration owner, bypassing the legacy single-tenant guard.
alter table public.attendance disable trigger trg_set_company_id;
insert into public.attendance(id,company_id,employee_id) values (gen_random_uuid(),'${companyB}','${U.empB}'),(gen_random_uuid(),'${companyB}','${U.ownerA}');
alter table public.attendance enable trigger trg_set_company_id;
`);
await db.exec(m3); console.log('session-scoped restrictive RLS migration: PASS');
await db.exec(m5); console.log('core configuration membership-role cutover: PASS');
await db.exec(m6); console.log('workforce self-service membership-role cutover: PASS');
await db.exec(`alter table public.attendance disable trigger trg_set_company_id;
alter table public.monthly_employee_targets disable trigger trg_set_company_id;
alter table public.employee_leave_settings disable trigger trg_set_company_id;
alter table public.employee_days_off disable trigger trg_set_company_id;
alter table public.employee_deductions disable trigger trg_set_company_id;
alter table public.employee_deduction_notifications disable trigger trg_set_company_id;
alter table public.employee_work_schedules disable trigger trg_set_company_id;`);


// Disable only the temporary legacy single-company guard in this disposable DB;
// the biz triggers remain active so the assertions exercise the RLS policies.
await db.exec(`alter table public.ad_campaigns disable trigger trg_set_company_id;
alter table public.application_types disable trigger trg_set_company_id;
alter table public.attendance_deduction_settings disable trigger trg_set_company_id;
alter table public.daily_report_deduction_settings disable trigger trg_set_company_id;
alter table public.monthly_company_targets disable trigger trg_set_company_id;
alter table public.work_schedules disable trigger trg_set_company_id;`);
// Disable the compatibility guard only inside this disposable DB so these assertions
// isolate RLS itself rather than the separate single-company write guard.
await db.exec(`alter table public.attendance disable trigger trg_set_company_id;
alter table public.employee_customers disable trigger trg_set_company_id;`);
const countFor=async(uid,sid,table)=>as(uid,sid,async()=>(await q(`select count(*)::int n from public.${table}`))[0].n);
const settingsCountFor=async(uid,sid)=>as(uid,sid,async()=>(await q('select count(*)::int n from public.company_settings_v2'))[0].n);
const tableCount=async(uid,sid,table,where='true')=>as(uid,sid,async()=>(await q(`select count(*)::int n from public.${table} where ${where}`))[0].n);
ok('attendance self-read is scoped to the employee and owner sees all company rows',await tableCount(U.empB,SID.empB,'attendance',`employee_id='${U.empB}'`)===1 && await tableCount(U.empB,SID.empB,'attendance')===1 && await tableCount(U.ownerA,SID.ownerA,'attendance')===3);
ok('monthly employee targets preserve self-read and owner management',await tableCount(U.empB,SID.empB,'monthly_employee_targets')===1 && await tableCount(U.ownerA,SID.ownerA,'monthly_employee_targets')===2);
ok('employee leave settings remain owner-managed only',await tableCount(U.empB,SID.empB,'employee_leave_settings')===0 && await tableCount(U.ownerA,SID.ownerA,'employee_leave_settings')===2);
ok('employee days off preserve self-read',await tableCount(U.empB,SID.empB,'employee_days_off')===1 && await tableCount(U.ownerA,SID.ownerA,'employee_days_off')===2);
ok('employee deductions preserve self-read',await tableCount(U.empB,SID.empB,'employee_deductions')===1 && await tableCount(U.ownerA,SID.ownerA,'employee_deductions')===2);
ok('employee work schedules preserve self-read',await tableCount(U.empB,SID.empB,'employee_work_schedules')===1 && await tableCount(U.ownerA,SID.ownerA,'employee_work_schedules')===2);
ok('deduction notifications preserve own-row read and update only',await tableCount(U.empB,SID.empB,'employee_deduction_notifications')===1 && await tableCount(U.ownerA,SID.ownerA,'employee_deduction_notifications')===2 && await as(U.empB,SID.empB,async()=>{const r=await db.query(`update employee_deduction_notifications set updated_at=now() where company_id='${companyB}' and employee_id='${U.empB}'`);return r.affectedRows===1;}) && await as(U.empB,SID.empB,async()=>{const r=await db.query(`update employee_deduction_notifications set updated_at=now() where company_id='${companyB}' and employee_id='${U.ownerA}'`);return r.affectedRows===0;}));
ok('membership owner role overrides global profile employee role',await as(U.ownerA,SID.ownerA,async()=> (await q("select teamhub_private.has_current_company_role(array['owner']::text[]) r"))[0].r===true));
ok('global profile owner does not grant owner role in employee membership',await as(U.empB,SID.empB,async()=> (await q("select teamhub_private.has_current_company_role(array['owner']::text[]) r"))[0].r===false && (await q("select teamhub_private.has_current_company_role(array['employee']::text[]) r"))[0].r===true));
ok('membership owner can manage campaigns despite global employee profile',await as(U.ownerA,SID.ownerA,async()=>{const r=await db.query(`update ad_campaigns set status='reviewed' where company_id='${companyA}'`);return r.affectedRows===2;}));
ok('global owner profile cannot manage campaigns with employee membership',await as(U.empB,SID.empB,async()=>{const r=await db.query(`update ad_campaigns set status='tampered' where company_id='${companyB}'`);return r.affectedRows===0;}));
ok('employee sees only open campaigns in selected company',await tableCount(U.empB,SID.empB,'ad_campaigns',"status='open'")===1);
ok('employee cannot see closed campaigns',await tableCount(U.empB,SID.empB,'ad_campaigns',"status='closed'")===0);
ok('employee sees only active application types',await tableCount(U.empB,SID.empB,'application_types','active is true')===1);
ok('employee cannot manage application types',await as(U.empB,SID.empB,async()=>{const r=await db.query(`update application_types set active=false where company_id='${companyB}'`);return r.affectedRows===0;}));
ok('attendance deduction settings remain owner-only',await tableCount(U.empB,SID.empB,'attendance_deduction_settings')===0 && await tableCount(U.ownerA,SID.ownerA,'attendance_deduction_settings')===2);
ok('daily report deduction settings remain owner-managed',await as(U.empB,SID.empB,async()=>{const r=await db.query(`update daily_report_deduction_settings set updated_at=now() where company_id='${companyB}'`);return r.affectedRows===0;}) && await as(U.ownerA,SID.ownerA,async()=>{const r=await db.query(`update daily_report_deduction_settings set updated_at=now() where company_id='${companyA}'`);return r.affectedRows===2;}));
ok('company targets remain readable to employees but writable only by owners',await tableCount(U.empB,SID.empB,'monthly_company_targets')===1 && await as(U.empB,SID.empB,async()=>{const r=await db.query(`update monthly_company_targets set updated_at=now() where company_id='${companyB}'`);return r.affectedRows===0;}));
ok('work schedules remain self-visible to employees and fully visible to company owner',await tableCount(U.empB,SID.empB,'work_schedules',`employee_id='${U.empB}'`)===1 && await tableCount(U.empB,SID.empB,'work_schedules')===1 && await tableCount(U.ownerA,SID.ownerA,'work_schedules')===2);

ok('single-membership Company A user sees only A rows',await countFor(U.empA,SID.empA,'attendance')===2);
ok('single-membership Company B user sees only B rows',await countFor(U.empB,SID.empB,'attendance')===1);
ok('Company B user sees only Company B settings',await settingsCountFor(U.empB,SID.empB)===1);
ok('multi-company user cannot read any company settings before selection',await settingsCountFor(U.multi,SID.multi)===0);
ok('multi-company user sees nothing until a company is selected',await countFor(U.multi,SID.multi,'attendance')===0);
ok('multi-company user can select Company B after server validation',await as(U.multi,SID.multi,async()=>{await q(`select public.set_current_company('${companyB}')`);return (await q('select count(*)::int n from attendance'))[0].n===2;}));
ok('company admin sees other memberships only in selected company',await as(U.multi,SID.multi,async()=>{await q(`select public.set_current_company('${companyB}')`);const own=(await q(`select count(*)::int n from company_memberships where profile_id='${U.ownerA}'`))[0].n;const total=(await q('select count(*)::int n from company_memberships'))[0].n;return own===0&&total===3;}));
ok('multi-company user can switch to Company A',await as(U.multi,SID.multi,async()=>{await q(`select public.set_current_company('${companyA}')`);return (await q('select count(*)::int n from attendance'))[0].n===3;}));
ok('selected Company A context exposes only Company A settings',await settingsCountFor(U.multi,SID.multi)===1);
ok('multi-company owner cannot update Company A settings while Company B is selected',await as(U.multi,SID.multi,async()=>{await q(`select public.set_current_company('${companyB}')`);const r=await db.query(`update company_settings_v2 set address='tampered' where company_id='${companyA}'`);return r.affectedRows===0;}));
ok('multi-company owner cannot edit Company A metadata while Company B is selected',await as(U.multi,SID.multi,async()=>{await q(`select public.set_current_company('${companyB}')`);const r=await db.query(`update companies set description='tampered' where id='${companyA}'`);return r.affectedRows===0;}));
ok('multi-company user cannot select a company without membership',await as(U.multi,SID.multi,async()=>{try{await q("select public.set_current_company('30000000-0000-0000-0000-000000000003')");return false;}catch{return true;}}));
ok('globally inactive profile has no company access',await countFor(U.inactive,SID.inactive,'attendance')===0);
const companyARow=(await q(`select id from employee_customers where company_id='${companyA}' limit 1`))[0].id;
ok('Company B user cannot update Company A rows',await as(U.empB,SID.empB,async()=>{const r=await db.query(`update employee_customers set updated_at=now() where id='${companyARow}'`);return r.affectedRows===0;}));
ok('Company B user cannot insert a Company A row',await as(U.empB,SID.empB,async()=>{try{await q(`insert into employee_customers(id,company_id) values (gen_random_uuid(),'${companyA}')`);return false;}catch{return true;}}));
ok('anon legacy permissive policy is restricted to zero rows',await (async()=>{await db.exec("set request.jwt.claim.sub=''; set request.jwt.claims='{}'; set role anon");try{return (await q('select count(*)::int n from attendance'))[0].n===0;}finally{await db.exec('reset role');}})());
await db.exec(`update companies set status='suspended' where id='${companyB}'`);
ok('suspended company immediately loses access',await countFor(U.empB,SID.empB,'attendance')===0);
await db.exec(`update companies set status='active' where id='${companyB}'`);

// Stage 4 privacy and search checks.
await db.exec(m4); console.log('professional profile migration: PASS');
await db.exec(`insert into professional_profiles(profile_id,headline,discoverable,show_company,show_job_title,public_company_id,country,department)
values ('${U.ownerA}','Founder',true,true,true,'${companyA}','Egypt','Operations'),
       ('${U.empA}','Sales rep',true,false,false,null,'Egypt','Sales'),
       ('${U.inactive}','Hidden',true,true,true,'${companyA}','Egypt','Sales'),
       ('${U.empB}','B team',true,true,true,'${companyB}','Egypt','Sales');`);
const search=async(uid,sid,term)=>as(uid,sid,async()=>q(`select * from search_professionals('${term}')`));
ok('search returns active discoverable profiles only',(await search(U.empB,SID.empB,'moh')).length===2);
ok('globally inactive profiles never appear in professional search',(await search(U.empB,SID.empB,'inactive')).length===0);
ok('opted-in company and job title come from the selected public membership',(await search(U.empB,SID.empB,'ahmed'))[0]?.company_name==='WANEES' && (await search(U.empB,SID.empB,'ahmed'))[0]?.job_title==='CEO');
ok('company and job title stay hidden when the profile owner opts out',(await search(U.empB,SID.empB,'mohamed'))[0]?.company_name===null && (await search(U.empB,SID.empB,'mohamed'))[0]?.job_title===null);
await db.exec(`update companies set visibility='private' where id='${companyA}'`);
ok('private company is never disclosed by professional search',(await search(U.empB,SID.empB,'ahmed'))[0]?.company_name===null && (await search(U.empB,SID.empB,'ahmed'))[0]?.job_title===null);
await db.exec(`update companies set visibility='public' where id='${companyA}'; update company_memberships set status='suspended' where profile_id='${U.ownerA}' and company_id='${companyA}'`);
ok('suspended membership hides company and job title',(await search(U.empB,SID.empB,'ahmed'))[0]?.company_name===null && (await search(U.empB,SID.empB,'ahmed'))[0]?.job_title===null);
await db.exec(`update company_memberships set status='active' where profile_id='${U.ownerA}' and company_id='${companyA}'`);
ok('search includes country and department',(await search(U.empB,SID.empB,'ahmed'))[0]?.country==='Egypt');
ok('short search terms return no results',(await search(U.empB,SID.empB,'mo')).length===0);
ok('LIKE wildcard characters are searched literally',(await search(U.empB,SID.empB,'%%%')).length===0 && (await search(U.empB,SID.empB,'___')).length===0);
await as(U.empA,SID.empA,()=>db.exec(`insert into user_blocks(blocker_id,blocked_id) values ('${U.empA}','${U.empB}')`));
ok('a user cannot forge another blocker identity',await as(U.empB,SID.empB,async()=>{try{await db.exec(`insert into user_blocks(blocker_id,blocked_id) values ('${U.empA}','${U.ownerA}')`);return false;}catch{return true;}}));
ok('a user cannot block their own identity',await as(U.empA,SID.empA,async()=>{try{await db.exec(`insert into user_blocks(blocker_id,blocked_id) values ('${U.empA}','${U.empA}')`);return false;}catch{return true;}}));
ok('blocking hides both directions',(await search(U.empA,SID.empA,'b employee')).length===0 && !(await search(U.empB,SID.empB,'mohamed')).some(p=>p.profile_id===U.empA));
const secondSession='10000000-0000-0000-0000-000000000099';
await db.exec(`insert into auth.sessions(id,user_id) values ('${secondSession}','${U.multi}')`);
ok('same person has independent company context per session',await countFor(U.multi,secondSession,'attendance')===0);
await db.exec(`delete from auth.sessions where id='${SID.multi}'`);
ok('revoked Auth session loses tenant access immediately',await countFor(U.multi,SID.multi,'attendance')===0);
await db.exec(`alter table public.ad_campaigns enable trigger trg_set_company_id;
alter table public.application_types enable trigger trg_set_company_id;
alter table public.attendance_deduction_settings enable trigger trg_set_company_id;
alter table public.daily_report_deduction_settings enable trigger trg_set_company_id;
alter table public.monthly_company_targets enable trigger trg_set_company_id;
alter table public.work_schedules enable trigger trg_set_company_id;
alter table public.attendance enable trigger trg_set_company_id;
alter table public.employee_customers enable trigger trg_set_company_id;
alter table public.monthly_employee_targets enable trigger trg_set_company_id;
alter table public.employee_leave_settings enable trigger trg_set_company_id;
alter table public.employee_days_off enable trigger trg_set_company_id;
alter table public.employee_deductions enable trigger trg_set_company_id;
alter table public.employee_deduction_notifications enable trigger trg_set_company_id;
alter table public.employee_work_schedules enable trigger trg_set_company_id;`);
console.log('Scratch tenant isolation tests complete.');
