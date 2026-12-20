import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["web-push"],
  experimental: {
    // Abas já visitadas voltam na hora por 30 s (o app recarrega ao salvar algo).
    staleTimes: { dynamic: 30, static: 180 },
  },
  async redirects() {
    return [
      {
        // maiscuidados.app -> www.maiscuidados.app
        source: "/:path*",
        has: [{ type: "host", value: "maiscuidados.app" }],
        destination: "https://www.maiscuidados.app/:path*",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
