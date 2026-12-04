import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The dev badge sits on top of the sidebar's user card; hide it.
  devIndicators: false,
  // PGlite ships WebAssembly + data files that must be loaded from node_modules, not bundled.
  serverExternalPackages: ["@electric-sql/pglite"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Nothing may be framed, except the example estimate that Settings and the
        // estimate preview show in a phone/computer frame.
        source: "/((?!estimate-example$|estimates/[^/]+/preview$).*)",
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
      },
      ...["/estimate-example", "/estimates/:id/preview"].map((source) => ({
        source,
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        ],
      })),
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
        ],
      },
    ];
  },
  outputFileTracingIncludes: {
    "/**": ["./drizzle/**/*"],
  },
};

export default nextConfig;
