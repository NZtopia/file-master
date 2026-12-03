import type { MetadataRoute } from "next";
import { SITE_PAGES, SITE_URL } from "@/lib/site";

// Built once with the site (also works in the desktop app's static export).
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return SITE_PAGES.map(({ path, priority }) => ({
    url: `${SITE_URL}${path === "/" ? "" : path}`,
    changeFrequency: "monthly",
    priority,
  }));
}
