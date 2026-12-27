import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Callout must never be framed by another site (clickjacking the Claim or
  // End Night buttons). X-Frame-Options covers old browsers, frame-ancestors
  // the current ones. Deliberately NOT a full CSP yet: script-src and friends
  // need their own pass (Supabase, the mock origin, next's inline scripts).
  // OpenNext applies these on Workers through its routing handler
  // (@opennextjs/aws core/routingHandler.js -> getNextConfigHeaders); static
  // files served straight from Workers Assets don't get them, and don't need
  // them, since only a document can be framed.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
