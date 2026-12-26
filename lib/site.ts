const host = process.env.VERCEL_PROJECT_PRODUCTION_URL; // set by Vercel; becomes the custom domain once one is added

export const siteUrl = new URL(host ? `https://${host}` : "http://localhost:3000");
