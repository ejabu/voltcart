// Authentication and sessions (Better Auth). Email + password accounts,
// database-backed sessions in httpOnly cookies, session listing/revocation
// and password reset. Routes live under /api/auth/* (Better Auth's own
// handler); the store's API reads the session with getViewer() in api.js.
import { betterAuth } from 'better-auth';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { rateLimit } from 'express-rate-limit';
import { pool } from './db.js';

const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');

if (!process.env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET.length < 32) {
  console.error('BETTER_AUTH_SECRET must be set to at least 32 random characters (openssl rand -base64 32). See .env.example.');
  process.exit(1);
}
const baseURL = process.env.BETTER_AUTH_URL || 'http://localhost:5173';

// Set from Express's req.ip (which honours `trust proxy`) just before the
// request reaches Better Auth, so sessions record the real client address
// rather than whatever X-Forwarded-For a client chose to send.
const CLIENT_IP_HEADER = 'x-voltcart-client-ip';

export const auth = betterAuth({
  appName: 'VoltCart',
  baseURL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: pool,
  // Extra origins allowed to call the auth API (comma separated), e.g. the
  // local production build on :5174.
  trustedOrigins: [baseURL, ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)],

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    autoSignIn: true,
    revokeSessionsOnPasswordReset: true,
    // No email provider is configured yet. In dev the reset link is printed
    // to the server console; in production it is never logged (anyone with
    // log access could take over the account). Wire up a provider (Resend,
    // Postmark, SES) here before relying on password reset in production.
    sendResetPassword: async ({ user, url }) => {
      if (isProd) console.warn(`Password reset requested for user ${user.id}, but no email provider is configured.`);
      else console.log(`\n[dev] Password reset link for ${user.email}:\n${url}\n`);
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // extend the expiry at most once a day while active
    // No cookie cache: every request checks the session row, so revoking a
    // session (sign out everywhere) takes effect immediately.
  },

  // Rate limiting is done by express-rate-limit in mountAuth(), keyed by
  // the proxy-aware req.ip. Better Auth's own limiter would key on raw
  // X-Forwarded-For, which a client can spoof.
  rateLimit: { enabled: false },

  advanced: {
    ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    cookiePrefix: 'voltcart',
  },
});

// POSTs to /api/auth (sign-in, sign-up, password reset, revocations):
// generous for a person, tight for credential stuffing.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: (req) => req.method === 'GET',
  message: { message: 'Too many attempts. Please try again in a few minutes.' },
});

const handler = toNodeHandler(auth);

// Must be mounted before express.json(): Better Auth reads the raw body.
export function mountAuth(app) {
  app.all('/api/auth/{*any}', authLimiter, (req, res, next) => {
    req.headers[CLIENT_IP_HEADER] = req.ip ?? '';
    handler(req, res).catch(next);
  });
}

// The signed-in user for an Express request, or null.
export async function getSessionUser(req) {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  return session?.user ?? null;
}
