import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["exceljs", "pg"],
  outputFileTracingIncludes: { "/api/**": ["./public/samples/*.xlsx"] },
};

export default nextConfig;
