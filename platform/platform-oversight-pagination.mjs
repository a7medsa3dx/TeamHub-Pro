export const PLATFORM_OVERSIGHT_PAGE_SIZE = 100;

export function parsePlatformOversightOffset(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, code: "INVALID_BODY" };
  }

  const offset = body.offset;
  if (offset === undefined) return { ok: true, offset: 0 };

  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > Number.MAX_SAFE_INTEGER - PLATFORM_OVERSIGHT_PAGE_SIZE
  ) {
    return { ok: false, code: "INVALID_PAGE" };
  }

  return { ok: true, offset };
}

export function getPlatformOversightNextOffset(offset, returnedCount) {
  return returnedCount === PLATFORM_OVERSIGHT_PAGE_SIZE
    ? offset + PLATFORM_OVERSIGHT_PAGE_SIZE
    : null;
}
