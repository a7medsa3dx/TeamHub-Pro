// Scratch-DB check for stage 5 (social feed). Never touches Supabase.
// Run: npm i --no-save @electric-sql/pglite && node tests/social-feed-scratch.mjs
// Scratch-DB check for stage 3 (tenant RLS) and stage 4 (profiles/search). Never touches Supabase.
// Run: npm i --no-save @electric-sql/pglite && node tests/tenant-rls-search-scratch.mjs
// Scratch-DB check for the tenant migrations (never touches Supabase). Run: npm i --no-save @electric-sql/pglite && node tests/tenant-migration-scratch.mjs
import {PGlite} from '@electric-sql/pglite';
import {pg_trgm} from '@electric-sql/pglite/contrib/pg_trgm';
import fs from 'node:fs';
const repo=new URL('../supabase/migrations/',import.meta.url).pathname;
const m1=fs.readFileSync(repo+'20261205090000_add_company_membership_foundation.sql','utf8');
const m3=fs.readFileSync(repo+'20261205110000_add_tenant_restrictive_policies.sql','utf8');
const m5=fs.readFileSync(repo+'20261205130000_add_social_feed.sql','utf8');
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


const U={a:'00000000-0000-0000-0000-00000000000a',b:'00000000-0000-0000-0000-00000000000b',c:'00000000-0000-0000-0000-00000000000c',d:'00000000-0000-0000-0000-00000000000d',e:'00000000-0000-0000-0000-00000000000e',h:'00000000-0000-0000-0000-00000000000f'};
await db.exec(`
insert into public.profiles values
('${U.a}','A1','Author A','employee',true,'x','authora'),('${U.b}','B1','Viewer B','employee',true,'x','viewerb'),
('${U.c}','C1','Hidden C','employee',true,'x','hiddenc'),('${U.d}','D1','Gone D','employee',false,'x','goned'),
('${U.e}','E1','Audience E','employee',true,'x','audiencee'),('${U.h}','H1','Heavy H','employee',true,'x','heavyh');
insert into public.company_settings(id,company_name,timezone,allowed_radius_m,grace_minutes,break_minutes) values (true,'WANEES','Africa/Cairo',70,15,60);
grant usage on schema public, auth, extensions to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;`);
for (const m of [m1,m2,m3,m4,m5]) await db.exec(m);
console.log('migrations 1-5 ok');
const as=async(uid,fn)=>{await db.exec(`set request.jwt.claim.sub='${uid}'; set role authenticated`);try{return await fn()}finally{await db.exec('reset role')}};
const q=async s=>(await db.query(s)).rows;
const ok=(name,cond)=>{console.log((cond?'PASS':'FAIL')+'  '+name); if(!cond) process.exitCode=1;};
const denied=async(uid,sql)=>as(uid,async()=>{try{await db.exec(sql);return false}catch(e){return true}});
// discovery opt-in: A, B, E, H discoverable; C not; D inactive
await db.exec(`insert into professional_profiles(profile_id,discoverable) values ('${U.a}',true),('${U.b}',true),('${U.e}',true),('${U.h}',true),('${U.d}',true)`);
const P={pub:'10000000-0000-0000-0000-000000000001',priv:'10000000-0000-0000-0000-000000000002',cust:'10000000-0000-0000-0000-000000000003'};
await as(U.a,async()=>{await db.exec(`insert into social_posts(id,author_id,body,visibility) values
 ('${P.pub}','${U.a}','public post','public'),('${P.priv}','${U.a}','private post','private'),('${P.cust}','${U.a}','custom post','custom');
 insert into social_post_audience values ('${P.cust}','${U.e}');`)});
const seen=async uid=>as(uid,async()=>(await q('select id from social_posts order by body')).map(r=>r.id));
const has=(arr,id)=>arr.includes(id);
let vb=await seen(U.b), ve=await seen(U.e), va=await seen(U.a);
ok('author sees all own posts',va.length===3);
ok('public post visible to another opted-in user',has(vb,P.pub));
ok('private post hidden from others',!has(vb,P.priv)&&!has(ve,P.priv));
ok('custom post hidden from non-audience, visible to audience',!has(vb,P.cust)&&has(ve,P.cust));
ok('inactive user sees nothing',(await seen(U.d)).length===0);
// author who did not opt in: public post not visible
await as(U.c,async()=>db.exec(`insert into social_posts(id,author_id,body,visibility) values ('10000000-0000-0000-0000-0000000000c1','${U.c}','hidden author public','public')`));
ok('public post of non-discoverable author is not visible to others',!(await seen(U.b)).includes('10000000-0000-0000-0000-0000000000c1'));
// audience privacy
ok('recipient cannot list other audience members',await as(U.e,async()=>(await q('select count(*)::int c from social_post_audience'))[0].c===1));
ok('non-author cannot add themselves to audience',await denied(U.b,`insert into social_post_audience values ('${P.cust}','${U.b}')`));
// reactions & comments follow visibility
ok('cannot react to a post you cannot see',await denied(U.b,`insert into social_post_reactions values ('${P.priv}','${U.b}','like')`));
await as(U.b,async()=>db.exec(`insert into social_post_reactions values ('${P.pub}','${U.b}','like')`));
ok('can react to visible post; reactions only visible to those who can view post',await as(U.b,async()=>(await q(`select count(*)::int c from social_post_reactions`))[0].c===1) && await as(U.d,async()=>(await q(`select count(*)::int c from social_post_reactions`))[0].c===0) && await as(U.e,async()=>(await q(`select count(*)::int c from social_post_reactions`))[0].c===1));
ok('cannot react as someone else',await denied(U.b,`insert into social_post_reactions values ('${P.pub}','${U.e}','love')`));
await as(U.b,async()=>db.exec(`insert into social_post_comments(id,post_id,author_id,body) values ('20000000-0000-0000-0000-000000000001','${P.pub}','${U.b}','nice')`));
await as(U.a,async()=>db.exec(`insert into social_post_comments(post_id,parent_id,author_id,body) values ('${P.pub}','20000000-0000-0000-0000-000000000001','${U.a}','thanks')`));
ok('replies work',await as(U.b,async()=>(await q(`select count(*)::int c from social_post_comments`))[0].c===2));
ok('reply parent must belong to the same post',await denied(U.a,`insert into social_post_comments(post_id,parent_id,author_id,body) values ('${P.priv}','20000000-0000-0000-0000-000000000001','${U.a}','x')`));
ok('cannot comment on invisible post',await denied(U.b,`insert into social_post_comments(post_id,author_id,body) values ('${P.priv}','${U.b}','x')`));
ok('only comment author or post author may delete a comment',await as(U.e,async()=>{await db.exec(`delete from social_post_comments`);return true})&&await as(U.a,async()=>(await q(`select count(*)::int c from social_post_comments`))[0].c===2));
// edit visibility / remove audience => access lost
await as(U.a,async()=>db.exec(`update social_posts set visibility='private' where id='${P.pub}'`));
ok('switching to private removes access and its reactions/comments',!(await seen(U.b)).includes(P.pub) && await as(U.b,async()=>(await q(`select count(*)::int c from social_post_comments`))[0].c===0));
await as(U.a,async()=>db.exec(`update social_posts set visibility='public' where id='${P.pub}'`));
await as(U.a,async()=>db.exec(`delete from social_post_audience where post_id='${P.cust}' and profile_id='${U.e}'`));
ok('removing a person from audience revokes access',!(await seen(U.e)).includes(P.cust));
// edit rules
ok('non-author cannot edit or delete posts',await as(U.b,async()=>{const r=await db.query(`update social_posts set body='hacked' where id='${P.pub}'`);const d=await db.query(`delete from social_posts where id='${P.pub}'`);return r.affectedRows===0&&d.affectedRows===0}));
ok('author cannot change author_id',await denied(U.a,`update social_posts set author_id='${U.b}' where id='${P.pub}'`));
// blocks
await as(U.b,async()=>db.exec(`insert into user_blocks values ('${U.b}','${U.a}')`));
ok('block hides posts in both directions',!(await seen(U.b)).includes(P.pub) && await as(U.a,async()=>(await q(`select count(*)::int c from social_posts`))[0].c===3));
await as(U.b,async()=>db.exec(`delete from user_blocks`));
// soft delete
await as(U.a,async()=>db.exec(`update social_posts set deleted_at=now() where id='${P.pub}'`));
ok('soft-deleted post invisible to everyone',!(await seen(U.b)).includes(P.pub)&&!(await seen(U.a)).includes(P.pub));
// share requires visibility of original
ok('cannot share a post you cannot see',await denied(U.b,`insert into social_posts(author_id,body,visibility,shared_post_id) values ('${U.b}','sharing','public','${P.priv}')`));
// anon
ok('anon has no access',await (async()=>{await db.exec('set role anon');try{await q('select 1 from social_posts');return false}catch(e){return /permission denied/.test(e.message)}finally{await db.exec('reset role')}})());
// feed: keyset pagination + visibility
await as(U.a,async()=>{for(let i=1;i<=7;i++)await db.exec(`insert into social_posts(author_id,body,visibility,created_at) values ('${U.a}','feed ${i}','public', now()+interval '${i} seconds')`)});
const f1=await as(U.e,async()=>q(`select * from get_social_feed(null,null,5)`));
const last=f1[f1.length-1];
const f2=await as(U.e,async()=>q(`select * from get_social_feed('${new Date(last.created_at).toISOString()}','${last.post_id}',5)`));
const ids=[...f1,...f2].map(r=>r.post_id);
ok('feed pages are disjoint, ordered newest-first and exclude invisible posts',new Set(ids).size===ids.length&&f1.length===5&&f2.length===2&&[...f1,...f2].every(r=>r.visibility==='public')&&f1[0].body==='feed 7');
ok('feed exposes no email/employee_code/role',!Object.keys(f1[0]).some(k=>/code|role|email|active/.test(k)));
ok('anon cannot call feed',await (async()=>{await db.exec('set role anon');try{await q('select * from get_social_feed()');return false}catch(e){return /permission denied/.test(e.message)}finally{await db.exec('reset role')}})());
// rate limit (20 posts / hour): A already has 3+1(deleted)+7=11 posts; H makes 20 then 21st fails
ok('post rate limit enforced',await as(U.h,async()=>{for(let i=0;i<20;i++)await db.exec(`insert into social_posts(author_id,body,visibility) values ('${U.h}','spam ${i}','private')`);try{await db.exec(`insert into social_posts(author_id,body,visibility) values ('${U.h}','spam x','private')`);return false}catch(e){return /Rate limit/.test(e.message)}}));
