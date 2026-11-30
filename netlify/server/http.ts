export function reply(status: number, headers: HeadersInit = {}) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('Cache-Control', 'no-store');
  return new Response(null, { status, headers: responseHeaders });
}

export async function readPayload(request: Request, maxBodySize = 32768): Promise<unknown> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let body = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(body + decoder.decode());
    bytes += value.byteLength;
    if (bytes > maxBodySize) {
      await reader.cancel();
      throw new RangeError();
    }
    body += decoder.decode(value, { stream: true });
  }
}

export function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== 'string') return null;
  const text = value.trim().toWellFormed();
  return text.length <= maxLength && !text.includes('\0') ? text : null;
}

export function isJSON(request: Request) {
  return request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json';
}
