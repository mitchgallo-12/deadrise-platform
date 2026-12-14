import type { NextConfig } from "next";

const config: NextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: "5mb" }, // broker spreadsheets
  },
};

export default config;
