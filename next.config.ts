import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Certificate + endorsement uploads go through a server action.
    // The upload action itself caps the total at 25 MB.
    serverActions: { bodySizeLimit: "26mb" },
  },
};

export default nextConfig;
