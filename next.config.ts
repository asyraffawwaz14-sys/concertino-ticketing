import type { NextConfig } from "next";
// Pin the workspace root: a stray package-lock.json in the home folder confuses Next's root detection.
const nextConfig: NextConfig = { outputFileTracingRoot: __dirname };
export default nextConfig;
