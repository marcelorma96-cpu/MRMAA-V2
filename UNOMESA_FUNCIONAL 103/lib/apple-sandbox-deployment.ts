import { appleRequestUrl } from './apple-request-url';
import type { SupabaseClient } from '@supabase/supabase-js';

export const APPLE_SANDBOX_ORIGIN = 'https://sandbox.unomesa.com';
const projectRef = /^[a-z0-9]{20}$/;

function unavailable(): never {
  throw new Error('APPLE_SANDBOX_DEPLOYMENT_UNVERIFIED');
}

function isSandboxHost(value?: string | URL): boolean {
  if (!value) return false;
  try { return new URL(value).hostname === 'sandbox.unomesa.com'; }
  catch { return false; }
}

// The real deployment can continue using its existing store configuration.
// An isolated deployment must prove its identity before it may admit any owner.
// A request host alone cannot opt a deployment into sandbox billing.
export async function verifyAppleSandboxDeployment(
  admin: Pick<SupabaseClient, 'rpc'>,
  requestUrl?: string | URL,
): Promise<boolean> {
  const enabled = process.env.APPLE_SANDBOX_DEPLOYMENT?.trim();
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const sandboxRef = process.env.APPLE_SANDBOX_PROJECT_REF?.trim() || '';
  const productionRef = process.env.APPLE_PRODUCTION_PROJECT_REF?.trim() || '';
  const database = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()?.replace(/\/$/, '');
  if (enabled !== 'true') {
    if ((enabled && enabled !== 'false') || isSandboxHost(site) || isSandboxHost(requestUrl) ||
        (projectRef.test(sandboxRef) && database === `https://${sandboxRef}.supabase.co`)) unavailable();
    return false;
  }
  if (site?.replace(/\/$/, '') !== APPLE_SANDBOX_ORIGIN ||
      process.env.APPLE_BILLING_MODE?.trim() !== 'test' ||
      !projectRef.test(sandboxRef) || !projectRef.test(productionRef) || sandboxRef === productionRef ||
      database !== `https://${sandboxRef}.supabase.co`) unavailable();
  if (requestUrl && new URL(requestUrl).origin !== APPLE_SANDBOX_ORIGIN) unavailable();

  // This service-only function exists solely on the separately provisioned
  // project. Recheck each entry point, including a webhook or background job.
  const { data, error } = await admin.rpc('v2_apple_sandbox_environment');
  if (error || data?.site_origin !== APPLE_SANDBOX_ORIGIN ||
      data?.sandbox_project_ref !== sandboxRef || data?.production_project_ref !== productionRef) unavailable();
  return true;
}

// Public HTTP entry points validate the origin seen by the trusted HTTPS proxy.
// Server-side reconciliation invoked under a lease has no request of its own.
export function verifyAppleSandboxRequest(admin: Pick<SupabaseClient, 'rpc'>, req: Request) {
  return verifyAppleSandboxDeployment(admin, appleRequestUrl(req));
}
