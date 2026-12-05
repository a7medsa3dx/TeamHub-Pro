// Scratch-DB check for stage 3 (tenant RLS) and stage 4 (profiles/search). Never touches Supabase.
// Run: npm i --no-save @electric-sql/pglite && node tests/tenant-rls-search-scratch.mjs
// Scratch-DB check for the tenant migrations (never touches Supabase). Run: npm i --no-save @electric-sql/pglite && node tests/tenant-migration-scratch.mjs
import {PGlite} from '@electric-sql/pglite';
import {pg_trgm} from '@electric-sql/pglite/contrib/pg_trgm';
import fs from 'node:fs';
const repo=new URL('../supabase/migrations/',import.meta.url).pathname;
const m1=fs.readFileSync(repo+'20261205090000_add_company_membership_foundation.sql','utf8');
const m3=fs.readFileSync(repo+'20261205110000_add_tenant_restrictive_policies.sql','utf8');
const m4=fs.readFileSync(repo+'20261205120000_add_professional_profiles_and_search.sql','utf8');
const m2=fs.readFileSync(repo+'20261205100000_add_company_ownership_columns.sql','utf8');
const tables=[...m2.matchAll(/^\s+'([a-z_]+)',?$/gm)].map(x=>x[1]);
const uniq=[...new Set(tables)];
console.log('tables in migration:',uniq.length);
const db=new PGlite({extensions:{pg_trgm}});
await db.exec('create schema extensions');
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

const U={ownerA:'00000000-0000-0000-0000-000000000001',empA:'00000000-0000-0000-0000-000000000002',gone:'00000000-0000-0000-0000-000000000004',empB:'00000000-0000-0000-0000-000000000003',quiet:'00000000-0000-0000-0000-000000000005'};
await db.exec(`
insert into public.profiles values
('${U.ownerA}','EMP001','Ahmed Mohamed','owner',true,'CEO','ahmedm'),
('${U.empA}','EMP002','Mohamed Tarek','employee',true,'Rep','mtarek'),
('${U.gone}','EMP004','Mohamed Gone','employee',false,'Rep','mgone'),
('${U.quiet}','EMP005','Mohamed Quiet','employee',true,'Rep','mquiet');
insert into public.company_settings(id,company_name,timezone,allowed_radius_m,grace_minutes,break_minutes) values (true,'WANEES','Africa/Cairo',70,15,60);
grant usage on schema public, auth, extensions to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
`);
await db.exec(m1);
// Simulate an operator-disabled trigger before the ownership backfill runs.
await db.exec('alter table public.attendance disable trigger biz;');
await db.exec(m2);
for(const t of ['attendance','employee_customers']){
  await db.exec(`alter table public.${t} enable row level security;
  create policy legacy_all on public.${t} for all to authenticated using (true) with check (true);
  create policy legacy_anon_all on public.${t} for select to anon using (true);
  grant all on public.${t} to authenticated;
  grant select on public.${t} to anon;`);
}
await db.exec(m3); console.log('m3 ok'); await db.exec(m4); console.log('m4 ok');
const as=async(uid,fn)=>{await db.exec(`set request.jwt.claim.sub='${uid}'; set role authenticated`);try{return await fn()}finally{await db.exec('reset role')}};
const q=async s=>(await db.query(s)).rows;
const ok=(name,cond)=>{console.log((cond?'PASS':'FAIL')+'  '+name); if(!cond) process.exitCode=1;};
// single company: no behaviour change
ok('active member sees both legacy rows',await as(U.empA,async()=>(await q('select count(*)::int c from attendance'))[0].c===2));
await as(U.empA,async()=>db.exec(`insert into attendance(id) values (gen_random_uuid())`));
ok('member insert without company_id succeeds (trigger tags before WITH CHECK)',await as(U.empA,async()=>(await q('select count(*)::int c from attendance'))[0].c===3));
ok('inactive profile sees nothing',await as(U.gone,async()=>(await q('select count(*)::int c from attendance'))[0].c===0));
ok('active company owner passes role helper',await as(U.ownerA,async()=>(await q(`select public.has_company_role((select id from companies where slug='wanees'), array['owner']::text[]) ok`))[0].ok===true));
await db.exec(`update public.companies set status='suspended' where slug='wanees'`);
ok('suspended company fails privileged role helper',await as(U.ownerA,async()=>(await q(`select public.has_company_role((select id from companies where slug='wanees'), array['owner']::text[]) ok`))[0].ok===false));
await db.exec(`update public.companies set status='active' where slug='wanees'`);
ok('legacy permissive anon policy is closed by restrictive tenant deny',await (async()=>{await db.exec('reset role');await db.exec(`set role anon`);try{return (await q('select count(*)::int c from attendance'))[0].c===0}catch(e){return false}finally{await db.exec('reset role')}})());
ok('backfill preserves an operator-disabled trigger',await (async()=>{const r=await q(`select tgenabled from pg_trigger where tgrelid='public.attendance'::regclass and tgname='biz'`);return r[0]?.tgenabled==='D'})());
ok('backfill restores originally enabled triggers',await (async()=>{const r=await q(`select tgenabled from pg_trigger where tgrelid='public.employee_customers'::regclass and tgname='biz'`);return r[0]?.tgenabled==='O'})());
ok('backfill does not fire business triggers', (await q('select count(*)::int c from public.fire_log'))[0].c===0);
// second company
await db.exec(`insert into public.profiles values ('${U.empB}','B001','Mohamed Samir','owner',true,'CEO','msamir');
insert into companies(slug,display_name,visibility) values ('b','Company B','public');
insert into company_memberships(company_id,profile_id,employee_code,role,status) select id,'${U.empB}','B001','owner','active' from companies where slug='b';`);
ok('other-company user sees none of company A rows',await as(U.empB,async()=>(await q('select count(*)::int c from attendance'))[0].c===0 && (await q('select count(*)::int c from employee_customers'))[0].c===0));
ok('other-company user cannot update company A rows',await as(U.empB,async()=>{const r=await db.query('update attendance set updated_at=now()');return r.affectedRows===0}));
ok('company A members still see company A rows',await as(U.ownerA,async()=>(await q('select count(*)::int c from attendance'))[0].c===3));
// search
await db.exec(`insert into professional_profiles(profile_id,headline,discoverable,show_company,show_job_title) values
('${U.ownerA}','Founder',true,true,true),('${U.empA}','Sales rep',true,false,false),('${U.gone}','x',true,true,true),('${U.empB}','CEO B',true,true,true);`);
const names=r=>r.map(x=>x.full_name).sort();
const s=async(u,t)=>as(u,async()=>q(`select * from search_professionals('${t}')`));
ok("'moh' finds active discoverable only (no inactive, no non-opted-in)",JSON.stringify(names(await s(U.empB,'moh')))===JSON.stringify(['Ahmed Mohamed','Mohamed Tarek']));
ok('case-insensitive username search',(await s(U.empB,'MTAR')).length===1);
ok('fewer than 3 chars returns nothing',(await s(U.empB,'mo')).length===0);
ok('overlong search input is rejected by the RPC filter',(await as(U.empB,async()=>q(`select * from search_professionals(repeat('x',61))`))).length===0);
ok('profile image fields reject non-HTTPS URLs',await (async()=>{try{await db.exec(`update professional_profiles set avatar_url='javascript:alert(1)' where profile_id='${U.ownerA}'`);return false}catch(e){return /check constraint/i.test(e.message)}})());
ok('LIKE wildcards are escaped',(await s(U.empB,'%%%')).length===0 && (await s(U.empB,'___')).length===0);
await db.exec(`update public.companies set visibility='public' where slug='wanees'`);
ok('public employer and job title are shown only for the single active membership',(await s(U.empB,'ahm'))[0].company_name==='WANEES' && (await s(U.empB,'ahm'))[0].job_title==='CEO' && (await s(U.empB,'mtar'))[0].job_title===null);
await db.exec(`insert into company_memberships(company_id,profile_id,employee_code,role,status,job_title) select id,'${U.ownerA}','B002','employee','active','Regional lead' from companies where slug='b'`);
ok('multi-company user is denied tenant rows until an explicit company context exists',await as(U.ownerA,async()=>(await q('select count(*)::int c from attendance'))[0].c===0));
ok('multiple public company memberships do not expose an arbitrary employer or role',(await s(U.empB,'ahm'))[0].company_name===null && (await s(U.empB,'ahm'))[0].job_title===null);
await db.exec(`update public.companies set visibility='private' where slug='wanees'`);
ok('private employer is hidden while the single remaining public membership is shown',(await s(U.empB,'ahm'))[0].company_name==='Company B' && (await s(U.empB,'ahm'))[0].company_name!=='WANEES' && (await s(U.empB,'ahm'))[0].job_title==='Regional lead');
ok('no employee_code/role/active columns exposed',!Object.keys((await s(U.empB,'ahm'))[0]).some(k=>/code|role|active/.test(k)));
await db.exec(`insert into user_blocks values ('${U.empA}','${U.empB}')`);
ok('block hides both directions',(await s(U.empB,'mtar')).length===0 && (await as(U.empA,async()=>q(`select * from search_professionals('msam')`))).length===0);
ok('blocked-user list returns only the caller own block records',await as(U.empA,async()=>{const r=await q('select * from list_my_blocked_professionals()');return r.length===1&&r[0].profile_id===U.empB}));
ok('anon cannot call search',await (async()=>{await db.exec(`set role anon`);try{await q(`select * from search_professionals('moh')`);return false}catch(e){return /permission denied/.test(e.message)}finally{await db.exec('reset role')}})());
ok('direct read of other profile blocked by RLS',await as(U.empB,async()=>(await q(`select count(*)::int c from professional_profiles`))[0].c===1));
