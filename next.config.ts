import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dev only. Next's badge sits bottom left by default, on top of Start Game, and
  // it grows when something fails, which is when the game gate needs that button.
  devIndicators: { position: 'top-left' },
  // `next dev` only. By default it drops a page nobody has opened for a minute
  // and recompiles it on the next visit, which reloads other open windows: in
  // the game gate that lands in the middle of a game.
  onDemandEntries: { maxInactiveAge: 60 * 60 * 1000, pagesBufferLength: 25 },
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
