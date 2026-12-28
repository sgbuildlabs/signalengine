/** No script-src or connect-src: Next.js needs nonces for its inline scripts, and the Supabase address differs per deployment. */
const securityHeaders = {
  'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

/** @type {import('next').NextConfig} */
const nextConfig = {
  typedRoutes: true,
  poweredByHeader: false,
  // Read from disk by lib/agents/lca.ts and peers.ts.
  outputFileTracingIncludes: { '/api/**': ['./data/vendor-staffing.json', './data/peers.json'] },
  headers: async () => [{ source: '/:path*', headers: Object.entries(securityHeaders).map(([key, value]) => ({ key, value })) }],
};

export default nextConfig;
