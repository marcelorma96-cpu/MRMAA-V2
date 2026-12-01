import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { appleRequestUrl } from './lib/apple-request-url';
import { APPLE_SANDBOX_ORIGIN, verifyAppleSandboxDeployment } from './lib/apple-sandbox-deployment';

const sandboxHost = new URL(APPLE_SANDBOX_ORIGIN).host;
const unavailableHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' };

function unavailable() {
  return new NextResponse(null, { status: 503, headers: unavailableHeaders });
}

const sandboxBillingPaths = new Set([
  '/api/billing/apple', '/api/billing/store', '/api/billing/refresh', '/api/billing/store-reconcile',
]);

type VerifiedConfig = { identity: string; until: number };
let verified: VerifiedConfig | undefined;
let inFlight: { identity: string; result: Promise<boolean> } | undefined;

// Check before serving the login page, client JS, static assets, APIs or callbacks.
// Production requests do not make an extra Supabase request.
export async function proxy(req: NextRequest) {
  const url = appleRequestUrl(req);
  const host = req.headers.get('host')?.toLowerCase();
  const flag = process.env.APPLE_SANDBOX_DEPLOYMENT?.trim();
  const sandboxBuild = process.env.UNOMESA_BUILT_FOR_APPLE_SANDBOX === 'true';
  const bakedSite = process.env.NEXT_PUBLIC_SITE_URL;
  const bakedUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const bakedKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const sandboxRef = process.env.APPLE_SANDBOX_PROJECT_REF?.trim();

  if (!sandboxBuild && (!flag || flag === 'false') &&
      url.hostname !== sandboxHost && host !== sandboxHost &&
      bakedSite?.replace(/\/$/, '') !== APPLE_SANDBOX_ORIGIN &&
      !(sandboxRef && bakedUrl?.replace(/\/$/, '') === `https://${sandboxRef}.supabase.co`)) {
    return NextResponse.next();
  }

  // Check both the immutable bundle and the runtime credentials. Indirect env
  // reads retrieve the actual process environment rather than Next's inlined
  // NEXT_PUBLIC constants; a promoted production bundle must fail closed.
  if (!sandboxBuild || flag !== 'true' || url.origin !== APPLE_SANDBOX_ORIGIN ||
      host !== sandboxHost || !bakedUrl || !bakedKey ||
      Reflect.get(process.env, 'NEXT_PUBLIC_SITE_URL') !== bakedSite ||
      Reflect.get(process.env, 'NEXT_PUBLIC_SUPABASE_URL') !== bakedUrl ||
      Reflect.get(process.env, 'NEXT_PUBLIC_SUPABASE_ANON_KEY') !== bakedKey) {
    return unavailable();
  }

  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (process.env.GOOGLE_PLAY_BILLING_ENABLED?.trim() === 'true' ||
      process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON || process.env.LEMON_SQUEEZY_API_KEY ||
      process.env.LEMON_SQUEEZY_WEBHOOK_SECRET) return unavailable();
  if (!secret || bakedSite?.replace(/\/$/, '') !== APPLE_SANDBOX_ORIGIN) return unavailable();
  // Includes all variables the proof depends on. This opaque, process-local
  // value never leaves the server. Only successful proofs are reused.
  const identity = JSON.stringify([bakedSite, bakedUrl, bakedKey, secret, sandboxRef,
    process.env.APPLE_PRODUCTION_PROJECT_REF, process.env.APPLE_BILLING_MODE]);
  if (verified?.identity !== identity || verified.until <= Date.now()) {
    try {
      if (inFlight?.identity !== identity) {
        const admin = createClient(bakedUrl, secret, { auth: { persistSession: false, autoRefreshToken: false } });
        const result = verifyAppleSandboxDeployment(admin, url).then(async marked => {
          if (!marked) return false;
          // Publishable keys are opaque: the project's Auth gateway must also
          // accept the same public key embedded in the WebView's JS.
          const health = await fetch(new URL('/auth/v1/settings', bakedUrl), {
            headers: { apikey: bakedKey }, cache: 'no-store', redirect: 'error',
            signal: AbortSignal.timeout(5000),
          });
          await health.body?.cancel();
          return health.ok;
        }).finally(() => {
          if (inFlight?.result === result) inFlight = undefined;
        });
        inFlight = { identity, result };
      }
      if (!await inFlight.result) return unavailable();
      verified = { identity, until: Date.now() + 30_000 };
    } catch {
      return unavailable();
    }
  }
  const path = url.pathname.replace(/\/$/, '');
  if (path.startsWith('/api/billing/') && !sandboxBillingPaths.has(path)) {
    return new NextResponse(null, { status: 404, headers: unavailableHeaders });
  }
  const response = NextResponse.next();
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
}

export const config = { matcher: '/:path*' };
