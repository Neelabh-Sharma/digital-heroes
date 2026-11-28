import crypto from 'crypto';

export const randomToken = (bytes = 48) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (input: string | Buffer) => crypto.createHash('sha256').update(input).digest('hex');
export const hmac = (secret: string, input: string) => crypto.createHmac('sha256', secret).update(input).digest('base64url');
export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}
