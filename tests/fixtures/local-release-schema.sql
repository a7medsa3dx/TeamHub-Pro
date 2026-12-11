-- Minimal legacy schema for an empty, throwaway Supabase stack.
-- Managed Auth and Storage schemas are provided by Supabase, not mocked here.
create schema if not exists private;
create table public.profiles (
  id uuid primary key references auth.users,
  username text not null unique, full_name text not null,
  active boolean not null default true, account_status text not null default 'active'
);
create table public.companies (id uuid primary key, status text not null default 'active');
create table public.company_memberships (
  company_id uuid references public.companies, user_id uuid references public.profiles,
  role text not null, status text not null default 'active', display_name text,
  primary key(company_id,user_id)
);
create table public.company_workspace_settings (company_id uuid primary key references public.companies);
create table public.sales_transactions (
  id bigint primary key, company_id uuid references public.companies,
  employee_id uuid references public.profiles, sale_date date, sale_type text, amount numeric
);
create table public.employee_sale_requests (like public.sales_transactions including all);

alter table public.companies enable row level security;
alter table public.company_memberships enable row level security;
alter table public.company_workspace_settings enable row level security;

alter table public.profiles enable row level security;
alter table public.sales_transactions enable row level security;
alter table public.employee_sale_requests enable row level security;
alter table public.employee_sale_requests add column status text not null;
grant select on public.profiles, public.sales_transactions, public.employee_sale_requests to authenticated;

-- A deliberately permissive fixture baseline proves the actual restrictive
-- tenant policies block foreign rows even with legacy SELECT access.
create policy fixture_profiles on public.profiles for select to authenticated using (true);
create policy fixture_sales on public.sales_transactions for select to authenticated using (true);
create policy fixture_sale_requests on public.employee_sale_requests for select to authenticated using (true);
