import { appleRequestUrl } from '@/lib/apple-request-url';
import type { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

// This is a routing hint for the iOS shell. Neither an account nor a purchase
// can obtain an entitlement from this response.
export function GET(req: NextRequest) {
  const requestUrl = appleRequestUrl(req);
  const mode = process.env.APPLE_BILLING_MODE?.trim();
  const headers = { 'Cache-Control': 'private, no-store, max-age=0', 'X-Robots-Tag': 'noindex' };
  if (requestUrl.origin !== 'https://www.unomesa.com' ||
      req.headers.get('host')?.toLowerCase() !== 'www.unomesa.com' ||
      process.env.APPLE_SANDBOX_DEPLOYMENT === 'true' ||
      (mode !== 'test' && mode !== 'live')) {
    return new Response(null, { status: 503, headers });
  }
  // One prerelease build may use the isolated site while released builds stay
  // live. The hint is public and grants no authority to read or write any data.
  const reviewBuild = process.env.APPLE_REVIEW_BUILD?.trim();
  const builds = requestUrl.searchParams.getAll('build');
  const reviewing = !!reviewBuild && /^[1-9]\d*$/.test(reviewBuild) &&
    builds.length === 1 && builds[0] === reviewBuild;
  return Response.json({ mode: reviewing ? 'test' : mode }, { headers });
}
