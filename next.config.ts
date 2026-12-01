import type { NextConfig } from "next";

/**
 * The desktop app (src-tauri) loads the site as static files from disk, so
 * its build exports plain HTML/JS/CSS. The website build is unchanged.
 * Set by scripts/desktop-ui.mjs.
 */
const desktop = process.env.FILEMASTER_DESKTOP === "1";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  // Partial prerendering can't be used with static export; nothing relies
  // on it (no "use cache" or similar), so the desktop build turns it off.
  cacheComponents: !desktop,
  partialPrefetching: !desktop,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Lets code check at build time which version it's in, so desktop-only
  // code is left out of the website and vice versa.
  env: { NEXT_PUBLIC_FILEMASTER_DESKTOP: desktop ? "1" : "" },
  ...(desktop && {
    output: "export",
    // "/convert/" → convert/index.html, which the app's file server finds.
    trailingSlash: true,
    productionBrowserSourceMaps: false,
  }),
};

export default nextConfig;
