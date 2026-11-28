import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Toda la app es de cliente (wallet), así que no usamos Cache Components.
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
