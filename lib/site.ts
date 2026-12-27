const host = process.env.VERCEL_PROJECT_PRODUCTION_URL; // set by Vercel; becomes the custom domain once one is added

// shortcut: Amplify gives its own address, and only in production. Write a custom domain here once there is one.
export const siteUrl = new URL(process.env.AMPLIFY_APP_URL ?? (host ? `https://${host}` : "http://localhost:3000"));
export const siteName = "TopicVisualizer";

export const absolute = (path: string) => new URL(path, siteUrl).href;

/** Structured data for the trail from the home page to this one. */
export const breadcrumbs = (trail: { name: string; path: string }[]) => ({
  "@type": "BreadcrumbList",
  itemListElement: [{ name: "Home", path: "/" }, ...trail].map(({ name, path }, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name,
    item: absolute(path),
  })),
});
