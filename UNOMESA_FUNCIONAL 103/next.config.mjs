const supabaseOrigin = (() => {
  try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "https://example.supabase.co").origin }
  catch { return "https://example.supabase.co" }
})()

// Public Supabase credentials are compiled into the WebView bundle. A sandbox
// artifact can only be built against the isolated project it will actually serve.
const isolatedApple = process.env.APPLE_SANDBOX_DEPLOYMENT === 'true'
const sandboxOrigin = 'https://sandbox.unomesa.com'
const publicSite = (process.env.NEXT_PUBLIC_SITE_URL || '').replace(/\/$/, '')
const sandboxRef = process.env.APPLE_SANDBOX_PROJECT_REF || ''
const liveRef = process.env.APPLE_PRODUCTION_PROJECT_REF || ''
const sandboxBackend = `https://${sandboxRef}.supabase.co`
if (isolatedApple || publicSite === sandboxOrigin || (sandboxRef && supabaseOrigin === sandboxBackend)) {
  if (!isolatedApple || publicSite !== sandboxOrigin || !/^[a-z0-9]{20}$/.test(sandboxRef)
    || !/^[a-z0-9]{20}$/.test(liveRef) || liveRef === sandboxRef
    || (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '') !== sandboxBackend
    || process.env.APPLE_BILLING_MODE !== 'test') {
    throw new Error('Incomplete or mismatched isolated Apple sandbox deployment')
  }
  if (process.env.GOOGLE_PLAY_BILLING_ENABLED?.trim() === 'true' || process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON
    || process.env.LEMON_SQUEEZY_API_KEY || process.env.LEMON_SQUEEZY_WEBHOOK_SECRET) {
    throw new Error('The isolated Apple sandbox must not have other payment credentials enabled')
  }
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
  let validPublicKey = /^sb_publishable_[A-Za-z0-9_-]+$/.test(publicKey)
  if (!validPublicKey) {
    try {
      const claims = JSON.parse(Buffer.from(publicKey.split('.')[1], 'base64url').toString('utf8'))
      validPublicKey = publicKey.split('.').length === 3 && claims.role === 'anon' && claims.ref === sandboxRef
    } catch { /* Never print credentials. */ }
  }
  if (!validPublicKey) throw new Error('Invalid public key for the isolated Supabase project')
}

// Google Ads conversion endpoints, including the initial GT/MX target markets.
// https://developers.google.com/tag-platform/security/guides/csp#google_ads
const googleAdsScripts = "https://www.googletagmanager.com https://www.googleadservices.com https://www.google.com"
const googleAdsImages = "https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://pagead2.googlesyndication.com https://www.google.com https://www.google.com.gt https://www.google.com.mx"
const googleAdsConnections = `${googleAdsImages} https://ad.doubleclick.net`

// Android's bundled export bridge reads browser-generated documents with
// fetch(blob:/data:). `self` alone blocks those reads in Chromium/WebView.
// Permit these local sources only for connections, not scripts or embedded objects.
const localDocumentConnections = "blob: data:"

const securityHeaders = [
  // Turnstile needs both its external script and its challenge iframe.
  // https://developers.cloudflare.com/turnstile/reference/content-security-policy/
  { key: "Content-Security-Policy", value: `default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://challenges.cloudflare.com https://connect.facebook.net ${googleAdsScripts}; frame-src 'self' https://challenges.cloudflare.com https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${supabaseOrigin} https://www.facebook.com ${googleAdsImages}; font-src 'self' data:; connect-src 'self' ${localDocumentConnections} ${supabaseOrigin} ${supabaseOrigin.replace("https://", "wss://")} https://www.facebook.com https://connect.facebook.net ${googleAdsConnections}; worker-src 'self' blob:; media-src 'self' blob:; upgrade-insecure-requests` },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: { UNOMESA_BUILT_FOR_APPLE_SANDBOX: isolatedApple ? 'true' : 'false' },
  poweredByHeader: false,
  outputFileTracingIncludes: { "/api/billing/**/*": ["./certificates/*.cer"] },
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/login", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/billing/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/mobile", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/auth/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      ...["login", "signup", "invite", "invitation", "reset", "support", "billing", "code", "error"].flatMap(key => ["/", "/es"].map(source => ({
        source, has: [{ type: "query", key }], headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      }))),
    ]
  },
}

export default nextConfig
