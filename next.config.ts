import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      { source: "/protocols", destination: "/networking", permanent: true },
      { source: "/protocols/:slug*", destination: "/networking/:slug*", permanent: true },
    ];
  },
};

export default nextConfig;
