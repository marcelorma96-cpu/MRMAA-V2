import { NextRequest, NextResponse } from 'next/server';
import { requestBody, serverClients, strictRateLimit, BillingError } from '@/lib/billing-server';
import { requireVerifiedMfa } from '@/lib/mfa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function reply(status: number, body: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: status === 202 || status === 200, ...body },
    { status, headers: { 'Cache-Control': 'private, no-store' } });
}
async function context(req: NextRequest) {
  const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new BillingError('AUTH', 401);
  const { client, admin } = serverClients(token);
  const { data, error } = await client.auth.getUser(token);
  const user = data?.user;
  if (error || !user?.id || !user.email || !user.email_confirmed_at) throw new BillingError('AUTH', 401);
  const alive = await client.rpc('v2_session_alive');
  if (alive.error || alive.data !== true) throw new BillingError('AUTH', 401);
  try { await requireVerifiedMfa(user, token); } catch { throw new BillingError('MFA', 403); }
  return { user, admin, client };
}

// Durable receipt only. This never grants access to a restaurant, deletes data
// or changes a subscription. A mail server cannot decide whether a ticket exists.
export async function POST(req: NextRequest) {
  try {
    const input = await requestBody(req, 1024);
    if (input?.intent !== 'request_personal_deletion' || !['en', 'es'].includes(input.language)) return reply(400);
    const { user, admin } = await context(req);
    await strictRateLimit(req, 'account:deletion-request', 2, user.id);
    const { data, error } = await admin.rpc('v2_record_deletion_request', {
      p_user_id: user.id, p_language: input.language,
    });
    if (error || typeof data !== 'string' || !/^[a-f0-9-]{36}$/i.test(data)) {
      console.error('[UnoMesa] UM-DELETION-RECORD');
      return reply(503);
    }
    return reply(202, { reference: data });
  } catch (err) { return reply(err instanceof BillingError ? err.status : 503); }
}

// Read-only, isolated support inbox. A reference can never be used as a grant.
// Verify the caller using their session, not the service credential.
export async function GET(req: NextRequest) {
  try {
    const { user, client, admin } = await context(req);
    const agent = await client.rpc('v2_is_support_agent');
    if (agent.error || agent.data !== true) return reply(403);
    await strictRateLimit(req, 'account:deletion-inbox', 30, user.id);
    const cursor = req.nextUrl.searchParams.get('after');
    if (cursor && !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(cursor)) return reply(400);
    let query = admin.from('v2_account_deletion_requests')
      .select('id,user_id,requested_at,language,notified_at')
      .is('closed_at', null).not('user_id', 'is', null)
      .order('requested_at', { ascending: true }).order('id', { ascending: true }).limit(26);
    if (cursor) {
      const row = await admin.from('v2_account_deletion_requests').select('requested_at').eq('id', cursor).maybeSingle();
      if (row.error || !row.data) return reply(409);
      const at = row.data.requested_at;
      query = query.or(`requested_at.gt.${at},and(requested_at.eq.${at},id.gt.${cursor})`);
    }
    const { data, error } = await query;
    if (error || !Array.isArray(data)) return reply(503);
    return reply(200, { items: data.slice(0, 25), hasMore: data.length > 25 });
  } catch (err) { return reply(err instanceof BillingError ? err.status : 503); }
}
