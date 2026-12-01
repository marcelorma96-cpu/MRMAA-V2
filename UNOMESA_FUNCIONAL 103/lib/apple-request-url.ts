// Next's Node server may use its loopback address as request.url even though
// the HTTPS gateway passed the original Host header. Only recover one of the
// two fixed app origins, never a client-selected redirect or provider URL.
export function appleRequestUrl(req: Pick<Request, 'url' | 'headers'>): URL {
  const url = new URL(req.url);
  const host = req.headers.get('host')?.toLowerCase();
  if (url.host === host || (host !== 'www.unomesa.com' && host !== 'sandbox.unomesa.com')) return url;
  if (!['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(url.hostname) ||
      req.headers.get('x-forwarded-proto') !== 'https') return url;
  const forwarded = req.headers.get('x-forwarded-host')?.toLowerCase();
  if (forwarded && forwarded !== host) return url;
  url.protocol = 'https:';
  url.host = host;
  url.port = '';
  return url;
}
