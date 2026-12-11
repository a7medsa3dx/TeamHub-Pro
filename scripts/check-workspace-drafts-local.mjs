/**
 * Run the real workspace foundation and RLS drafts against synthetic data in
 * in-memory PostgreSQL. This covers these two drafts only, not Supabase Auth,
 * API, the operational backfill or deployment staging.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const moduleName = process.env.TEAMHUB_PGLITE_MODULE
  ? pathToFileURL(process.env.TEAMHUB_PGLITE_MODULE).href
  : '@electric-sql/pglite';
const { PGlite } = await import(moduleName);
const db = new PGlite();
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [owner, member, suspended, outsider, southOwner] = [1, 2, 3, 4, 5].map(id);
const south = id(90);
const draft = name =>
  readFile(new URL(`../supabase/drafts/${name}.sql.draft`, import.meta.url), 'utf8');

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema private;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    create table public.company_settings (id boolean primary key, company_name text);
    create table public.profiles (
      id uuid primary key, role text not null, active boolean not null,
      employee_code text, full_name text, job_title text,
      created_at timestamptz not null default now()
    );
    insert into public.company_settings values (true, 'Example North');
    insert into public.profiles (id, role, active, employee_code) values
      ('${owner}', 'owner', true, 'OWNER'),
      ('${member}', 'employee', true, 'SAME-CODE'),
      ('${suspended}', 'employee', false, 'INACTIVE');
  `);
  await db.exec(await draft('20261205_workspace_membership_foundation'));
  const result = await db.query("select id, created_by from public.companies where slug = 'example-north'");
  assert.equal(result.rows.length, 1);
  const [{ id: north, created_by }] = result.rows;
  assert.equal(created_by, owner);
  assert.deepEqual((await db.query(`
    select p.id, p.account_status, m.role, m.status
    from public.profiles p join public.company_memberships m on m.user_id = p.id
    order by p.id
  `)).rows, [
    { id: owner, account_status: 'active', role: 'owner', status: 'active' },
    { id: member, account_status: 'active', role: 'member', status: 'active' },
    { id: suspended, account_status: 'suspended', role: 'member', status: 'active' },
  ]);

  // Minimal test substitute for the table provided by the operational backfill.
  await db.exec(`
    create table public.company_workspace_settings (company_id uuid primary key);
    alter table public.company_workspace_settings enable row level security;
    insert into public.profiles (id, role, active) values
      ('${outsider}', 'employee', true), ('${southOwner}', 'owner', true);
    insert into public.companies (id, name, slug, created_by)
      values ('${south}', 'Example South', 'example-south', '${southOwner}');
    insert into public.company_memberships (company_id, user_id, role, employee_code)
      values ('${south}', '${southOwner}', 'owner', 'same-code');
    insert into public.company_workspace_settings values ('${north}'), ('${south}');
  `);
  await db.exec(await draft('20261205_workspace_membership_rls'));

  async function readAs(user) {
    await db.exec(`set role authenticated; set "request.jwt.claim.sub" to '${user}'`);
    try {
      const companies = await db.query('select slug from public.companies order by slug');
      const members = await db.query('select user_id from public.company_memberships order by user_id');
      const settings = await db.query('select company_id from public.company_workspace_settings order by company_id');
      return [companies.rows.map(r => r.slug), members.rows.map(r => r.user_id), settings.rows.map(r => r.company_id)];
    } finally {
      await db.exec('reset role; reset "request.jwt.claim.sub"');
    }
  }

  assert.deepEqual(await readAs(owner), [['example-north'], [owner, member, suspended], [north]]);
  assert.deepEqual(await readAs(member), [['example-north'], [member], [north]]);
  assert.deepEqual(await readAs(southOwner), [['example-south'], [southOwner], [south]]);
  assert.deepEqual(await readAs(suspended), [[], [], []]);
  assert.deepEqual(await readAs(outsider), [[], [], []]);
  await db.exec(`update public.company_memberships set status = 'suspended' where user_id = '${member}'`);
  assert.deepEqual(await readAs(member), [[], [], []]);
  console.log('Workspace SQL smoke passed: backfill, two-company RLS, and membership states.');
} finally {
  await db.close();
}
