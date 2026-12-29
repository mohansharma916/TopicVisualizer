export const siteUrl = new URL("https://seehowitworks.knowyourviews.com");
export const siteName = "SeeHowItWorks";
export const siteDescription =
  "Free interactive, step-by-step animated lessons explaining algorithms, system design, networking, cybersecurity, AI, electronics, and AWS.";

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
