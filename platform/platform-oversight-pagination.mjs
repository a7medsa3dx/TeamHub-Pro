export const PLATFORM_OVERSIGHT_PAGE_SIZE = 100;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;\nconst TIMESTAMP_PATTERN = /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,6})?(?:Z|[+-]\\d{2}:\\d{2})$/;

export function parsePlatformOversightCursor(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, code: "INVALID_BODY" };
  }

  if (Object.hasOwn(body, "offset")) {
    return { ok: false, code: "INVALID_PAGE" };
  }

  if (body.cursor === undefined || body.cursor === null) {
    return { ok: true, cursor: null };
  }

  const cursor = body.cursor;
  if (
    typeof cursor !== "object" ||
    Array.isArray(cursor) ||
    Object.keys(cursor).length !== 2 ||
    typeof cursor.created_at !== "string" ||
    typeof cursor.id !== "string" ||
    !UUID_PATTERN.test(cursor.id)
  ) {
    return { ok: false, code: "INVALID_PAGE" };
  }

  const timestamp = new Date(cursor.created_at);
  if (
    !Number.isFinite(timestamp.getTime()) ||
    timestamp.toISOString() !== cursor.created_at
  ) {
    return { ok: false, code: "INVALID_PAGE" };
  }

  return {
    ok: true,
    cursor: { created_at: cursor.created_at, id: cursor.id.toLowerCase() },
  };
}

export function getPlatformOversightNextCursor(lastCompany, returnedCount) {
  if (returnedCount !== PLATFORM_OVERSIGHT_PAGE_SIZE || !lastCompany) return null;
  return {
    created_at: lastCompany.created_at,
    id: lastCompany.id,
  };
}
