import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The API runs separately; the browser talks to it through this origin so cookies stay same-site.
  async rewrites() {
    const api = process.env.API_ORIGIN ?? "http://127.0.0.1:8080";
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
