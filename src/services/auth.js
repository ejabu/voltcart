// The only place the React app talks to Better Auth (/api/auth/*). Pages
// use these through TanStack Query (src/utils/useSession.js), never the
// auth client directly. Every function throws an Error with .status on
// failure, like services/api.js.
import { createAuthClient } from 'better-auth/client';

// Same origin as the app, so the session cookie (httpOnly) rides along.
const client = createAuthClient();

async function unwrap(promise) {
  const { data, error } = await promise;
  if (error) {
    const err = new Error(error.message || error.statusText || 'Something went wrong. Please try again.');
    err.status = error.status;
    err.code = error.code;
    throw err;
  }
  return data;
}

// { user, session } or null when signed out.
export const getSession = async () => (await unwrap(client.getSession())) ?? null;

export const signUp = ({ name, email, password }) => unwrap(client.signUp.email({ name, email, password }));

// rememberMe false = session cookie that ends when the browser closes.
export const signIn = ({ email, password, rememberMe = true }) =>
  unwrap(client.signIn.email({ email, password, rememberMe }));

export const signOut = () => unwrap(client.signOut());

export const updateName = (name) => unwrap(client.updateUser({ name }));

export const changePassword = ({ currentPassword, newPassword, revokeOtherSessions }) =>
  unwrap(client.changePassword({ currentPassword, newPassword, revokeOtherSessions }));

// Active sessions for the signed-in user (one per device/browser).
export const listSessions = () => unwrap(client.listSessions());

export const revokeSession = (token) => unwrap(client.revokeSession({ token }));

export const revokeOtherSessions = () => unwrap(client.revokeOtherSessions());

// Always reports success to the UI, whether or not the email has an
// account, so the form can't be used to discover registered emails.
export const requestPasswordReset = (email) =>
  unwrap(client.requestPasswordReset({ email, redirectTo: '/reset-password' }));

export const resetPassword = ({ token, newPassword }) => unwrap(client.resetPassword({ token, newPassword }));
