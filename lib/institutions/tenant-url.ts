import "server-only";

const DEFAULT_CORE_PLATFORM_URL = "https://core-platform.tengeneza.app";

/**
 * The institution's own Core Platform address: `<slug>.<core platform host>`,
 * e.g. hotel-de-ville.core-platform.tengeneza.app. Follows CORE_PLATFORM_URL
 * so staging and local setups point at the right host. Returns null when the
 * slug or the configured URL cannot form a valid address.
 */
export function tenantUrl(slug: string | null | undefined) {
  const cleanSlug = slug?.trim().toLowerCase();
  if (!cleanSlug || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(cleanSlug)) return null;

  try {
    const url = new URL(process.env.CORE_PLATFORM_URL?.trim() || DEFAULT_CORE_PLATFORM_URL);
    url.hostname = `${cleanSlug}.${url.hostname}`;
    return { href: url.origin, label: url.host };
  } catch {
    return null;
  }
}
