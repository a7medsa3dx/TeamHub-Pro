import {
  canResetCompanyMemberPassword,
  isSameCompanyMembership,
  requireTenantRole,
  resolveTenantActor,
} from "../supabase/functions/_shared/tenant-auth.ts";

function mockAdmin(profile: Record<string, unknown> | null, memberships: Record<string, unknown>[], companyStatus = "active") {
  return {
    from(table: string) {
      const filters: Record<string, string> = {};
      const query: any = {
        select() { return query; },
        eq(column: string, value: string) { filters[column] = value; return query; },
        maybeSingle() {\n          const data = table === "profiles" ? profile : table === "companies" ? { status: companyStatus } : null;\n          return Promise.resolve({ data, error: null });\n        },
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          const data = table === "profiles"
            ? profile
            : memberships.filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value));
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
}

Deno.test("tenant actor resolution requires authenticated identity and active global account", async () => {
  const noAuth = await resolveTenantActor(mockAdmin({ account_status: "active" }, []), null);
  if (noAuth.ok || noAuth.code !== "AUTH_REQUIRED") throw new Error("Expected AUTH_REQUIRED");

  const suspended = await resolveTenantActor(
    mockAdmin({ account_status: "suspended" }, [{ user_id: "u1", company_id: "c1", role: "owner", status: "active" }]),
    "u1",
  );
  if (suspended.ok || suspended.code !== "ACCOUNT_INACTIVE") throw new Error("Expected ACCOUNT_INACTIVE");
});

Deno.test("tenant actor resolution rejects no membership and requires explicit selection for multiple companies", async () => {
  const noMembership = await resolveTenantActor(mockAdmin({ account_status: "active" }, []), "u1");
  if (noMembership.ok || noMembership.code !== "NO_ACTIVE_MEMBERSHIP") throw new Error("Expected NO_ACTIVE_MEMBERSHIP");

  const multi = await resolveTenantActor(mockAdmin({ account_status: "active" }, [
    { user_id: "u1", company_id: "c1", role: "owner", status: "active", employee_code: "A1" },
    { user_id: "u1", company_id: "c2", role: "member", status: "active", employee_code: "B1" },
  ]), "u1");
  if (multi.ok || multi.code !== "COMPANY_SELECTION_REQUIRED") throw new Error("Expected COMPANY_SELECTION_REQUIRED");
});

Deno.test("requested company must match one active membership and returns database-loaded role", async () => {
  const admin = mockAdmin({ account_status: "active" }, [
    { user_id: "u1", company_id: "c1", role: "owner", status: "active", employee_code: "A1" },
    { user_id: "u1", company_id: "c2", role: "member", status: "active", employee_code: "B1" },
  ]);
  const selected = await resolveTenantActor(admin, "u1", "c2");
  if (!selected.ok || selected.actor.companyId !== "c2" || selected.actor.role !== "member") {
    throw new Error("Expected company c2 membership resolved from database");
  }

  const denied = await resolveTenantActor(admin, "u1", "c3");
  if (denied.ok || denied.code !== "COMPANY_ACCESS_DENIED") throw new Error("Expected COMPANY_ACCESS_DENIED");
});


Deno.test("tenant actor resolution rejects suspended or archived companies", async () => {
  const result = await resolveTenantActor(
    mockAdmin({ account_status: "active" }, [
      { user_id: "u1", company_id: "c1", role: "owner", status: "active" },
    ], "suspended"),
    "u1",
    "c1",
  );
  if (result.ok || result.code !== "COMPANY_ACCESS_DENIED") {
    throw new Error("Expected suspended company to deny access");
  }
});

Deno.test("privileged company actions require same-company active membership and scoped role", async () => {
  const admin = mockAdmin({ account_status: "active" }, [
    { user_id: "u1", company_id: "c1", role: "owner", status: "active", employee_code: null },
  ]);
  const result = await resolveTenantActor(admin, "u1", "c1");
  if (!result.ok) throw new Error("Expected active owner");
  const actor = result.actor;

  if (!requireTenantRole(actor, ["owner", "admin"])) throw new Error("Owner role should pass");
  if (requireTenantRole(actor, ["member"])) throw new Error("Owner must not be treated as member");
  if (!isSameCompanyMembership(actor, { user_id: "u1", company_id: "c1", status: "active" })) {
    throw new Error("Same-company active target should pass");
  }
  if (isSameCompanyMembership(actor, { user_id: "u1", company_id: "c2", status: "active" })) {
    throw new Error("Cross-company target must fail");
  }
  if (!canResetCompanyMemberPassword(actor, { user_id: "u1", company_id: "c1", role: "member", status: "active" })) {
    throw new Error("Owner should reset same-company active member password");
  }
  if (canResetCompanyMemberPassword(actor, { user_id: "u1", company_id: "c2", role: "member", status: "active" })) {
    throw new Error("Cross-company password reset must fail");
  }
  if (canResetCompanyMemberPassword(actor, { user_id: "u1", company_id: "c1", role: "owner", status: "active" })) {
    throw new Error("Owner must not reset another owner through employee reset endpoint");
  }
});
