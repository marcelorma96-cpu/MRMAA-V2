import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { smtpCredentials } from '@/lib/smtp-credentials';
import { serverClients } from '@/lib/billing-server';
import { mailSender } from '@/lib/mail-brand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const recipient = 'support@unomesa.com';

function result(status: number, sent = 0) {
  return NextResponse.json({ ok: status === 200, sent }, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

// Only the Vercel schedule can deliver notifications. SMTP, the browser and
// the support inbox cannot close a personal request or issue support access.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from('Bearer ' + (secret || ''));
  const supplied = Buffer.from(req.headers.get('authorization') || '');
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) return result(401);

  let sent = 0;
  let stage = 'QUEUE';
  let transport: ReturnType<typeof nodemailer.createTransport> | undefined;
  try {
    const { admin } = serverClients();
    const deadline = Date.now() + 20000;
    while (sent < 5 && Date.now() < deadline) {
      stage = 'QUEUE';
      const claim = await admin.rpc('v2_claim_deletion_mail');
      if (claim.error || !Array.isArray(claim.data)) throw Error();
      const ticket = claim.data[0];
      if (!ticket) break;

      stage = 'CONFIG';
      const { host, user: login, pass, port } = smtpCredentials();
      const from = mailSender('support');
      stage = 'OWNER';
      const { data, error } = await admin.auth.admin.getUserById(ticket.user_id);
      const owner = data?.user;
      if (error || !owner?.email || owner.id !== ticket.user_id || !owner.email_confirmed_at) throw Error();
      transport ??= nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: true,
        auth: { user: login, pass }, connectionTimeout: 6000, greetingTimeout: 5000, socketTimeout: 10000,
        disableFileAccess: true, disableUrlAccess: true });

      stage = 'SMTP';
      const delivery = await transport.sendMail({ from, to: recipient,
        messageId: `<personal-deletion-${ticket.id}@unomesa.com>`,
        subject: 'UnoMesa · Solicitud de eliminación personal ' + ticket.id,
        text: ['Solicitud de eliminación personal registrada en UnoMesa.', 'Referencia ' + ticket.id,
          'Cuenta ' + ticket.user_id, 'Correo verificado actual ' + owner.email, 'Idioma ' + ticket.language,
          'Fecha ' + ticket.requested_at, 'Verifique identidad y alcance antes de actuar. Confirme al titular la finalización.',
          'No autoriza entrar al restaurante, cerrarlo ni cancelar suscripciones.',
          'Si recibe otra copia de la misma referencia, procese la solicitud una sola vez.'].join('\n') });
      if (!delivery.accepted?.some((address: unknown) => String(address).toLowerCase() === recipient)) throw Error();
      stage = 'SAVE';
      const saved = await admin.from('v2_account_deletion_requests')
        .update({ notified_at: new Date().toISOString() })
        .eq('id', ticket.id).eq('attempts', ticket.attempts).is('notified_at', null)
        .is('closed_at', null).select('id').maybeSingle();
      if (saved.error || saved.data?.id !== ticket.id) throw Error();
      sent++;
    }
    return result(200, sent);
  } catch (err) {
    // The lease schedules a retry even if the process is interrupted. Never
    // expose an address, request ID, SMTP reply or authentication material.
    const auth = stage === 'SMTP' && (err as {responseCode?: number})?.responseCode === 535;
    console.error('[UnoMesa] UM-DELETION-' + (auth ? 'SMTP-AUTH' : stage));
    return result(503, sent);
  } finally { transport?.close(); }
}
