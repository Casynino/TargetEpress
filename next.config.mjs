import { PORTFOLIO_URL } from "./lib/portfolio.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // /nino was Nino's own page of work and is now a site of its own. Permanent, with everything under
  // it, so links already shared and search results still arrive.
  async redirects() {
    return [{ source: "/nino/:path*", destination: PORTFOLIO_URL, permanent: true }];
  },
  // A verification build must not fight the running dev server for `.next`.
  // Unset in normal use, so Vercel and `npm run build` are untouched.
  ...(process.env.NEXT_BUILD_DIST_DIR
    ? { distDir: process.env.NEXT_BUILD_DIST_DIR }
    : {}),
  experimental: {
    // Cargo photo uploads and bulk batch actions travel through server actions.
    serverActions: {
      // Vercel refuses a serverless request body over 4.5 MB and no setting
      // raises it, so anything above this was a promise the platform breaks —
      // the request dies at the edge and the action never runs, which is why
      // the failure surfaced as "Something went wrong" with nothing saved.
      // Photos are shrunk in the browser before they get here; see PhotoCapture.
      bodySizeLimit: "4mb",
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        // Cargo photos and proof-of-delivery images live in Vercel Blob.
        protocol: "https",
        hostname: "**.public.blob.vercel-storage.com",
      },
    ],
  },
};

export default nextConfig;
