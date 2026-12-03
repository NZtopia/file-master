/**
 * Site-wide details used by the footer, the Privacy / Terms / About /
 * Contact pages and the sitemap. Change them here, once.
 */

export const SITE_NAME = "filekoi";

/** The live website's address (used for the sitemap). No trailing slash. */
export const SITE_URL = "https://filekoi.com";

/**
 * The email address people can write to. Shown on Contact, Privacy and
 * Terms. (If set to null, those pages say the address is coming soon.)
 */
export const CONTACT_EMAIL: string | null = "support@filekoi.com";

/** Every page on the site, for the sitemap. */
export const SITE_PAGES: { path: string; priority: number }[] = [
  { path: "/", priority: 1 },
  { path: "/convert", priority: 0.9 },
  { path: "/annotate", priority: 0.9 },
  { path: "/image-tools", priority: 0.8 },
  { path: "/image-tools/compress", priority: 0.8 },
  { path: "/image-tools/upscale", priority: 0.8 },
  { path: "/image-tools/crop", priority: 0.8 },
  { path: "/combine", priority: 0.9 },
  { path: "/about", priority: 0.5 },
  { path: "/contact", priority: 0.4 },
  { path: "/privacy", priority: 0.3 },
  { path: "/terms", priority: 0.3 },
];
