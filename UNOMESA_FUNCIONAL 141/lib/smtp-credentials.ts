// Server only. Google displays app passwords in four groups. Strip whitespace
// only for that format and host. A different SMTP password can contain spaces.
export function smtpCredentials(env: NodeJS.ProcessEnv = process.env) {
  const host = env.MRMAA_SMTP_HOST?.trim();
  const user = env.MRMAA_SMTP_USER?.trim();
  const raw = env.MRMAA_SMTP_PASSWORD;
  const port = Number(env.MRMAA_SMTP_PORT || 465);
  const compact = raw?.replace(/\s/g, '');
  const pass = host?.toLowerCase() === 'smtp.gmail.com' && compact && /^[a-z]{16}$/i.test(compact)
    ? compact : raw;
  if (!host || !user || !pass || ![465, 587].includes(port)) throw new Error('EMAIL_CONFIG');
  return { host, user, pass, port };
}
