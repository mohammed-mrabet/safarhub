import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];

const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  // The traveller's browser only talks to this origin; src/app/api/[...path]/route.ts and
  // src/app/auth/[...path]/route.ts forward to the gateway (read at runtime, unlike
  // rewrites, which a standalone build freezes).
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default config;
