import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["sharp", "@resvg/resvg-js", "ag-psd"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
