import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate } from 'react-router-dom';
import { changePassword, listSessions, revokeOtherSessions, revokeSession, signOut, updateName } from '../services/auth';
import { SESSION_KEY, useAuthTransitions, useSession } from '../utils/useSession';
import { describeDevice, formatDateTime } from '../utils/format';
import { useToast } from '../context/ToastContext';
import Field from '../components/Field';
import Spinner from '../components/Spinner';
import { MIN_PASSWORD } from './SignUp';

export default function Account() {
  const session = useSession();
  // Set when the shopper signs out here, so the guard below sends them to
  // the shop instead of back to the sign-in page.
  const [signedOut, setSignedOut] = useState(false);

  if (session.isPending) return <Spinner label="Loading your account…" />;
  if (!session.user) return <Navigate to={signedOut ? '/' : '/signin?next=/account'} replace />;

  return (
    <>
      <h1>Your account</h1>
      <div className="account-grid">
        <div>
          <Profile user={session.user} onSignedOut={() => setSignedOut(true)} />
          <PasswordForm />
        </div>
        <Sessions currentToken={session.data.session.token} />
      </div>
    </>
  );
}

function Profile({ user, onSignedOut }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { afterSignOut } = useAuthTransitions();
  const [name, setName] = useState(user.name);

  const save = useMutation({
    mutationFn: updateName,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: SESSION_KEY });
      toast('Name updated');
    },
  });
  const logout = useMutation({
    mutationFn: signOut,
    onSuccess: () => {
      onSignedOut();
      afterSignOut();
      toast('Signed out');
    },
  });

  return (
    <section className="panel">
      <h2>Profile</h2>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) save.mutate(name.trim()); }}>
        <Field label="Name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
        <Field label="Email" type="email" value={user.email} readOnly disabled />
        {save.error && <p className="error small">{save.error.message}</p>}
        <div className="panel-actions">
          <button type="submit" className="btn btn-sm" disabled={save.isPending || name.trim() === user.name || !name.trim()}>Save name</button>
          <button type="button" className="btn btn-sm" disabled={logout.isPending} onClick={() => logout.mutate()}>
            {logout.isPending ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </form>
      <p className="muted small">Member since {formatDateTime(user.createdAt)}</p>
    </section>
  );
}

function PasswordForm() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const empty = { currentPassword: '', newPassword: '', confirm: '', revokeOtherSessions: true };
  const [form, setForm] = useState(empty);
  const [formError, setFormError] = useState('');

  const mutation = useMutation({
    mutationFn: changePassword,
    onSuccess: () => {
      setForm(empty);
      // Revoking other sessions rotates this one too.
      queryClient.invalidateQueries({ queryKey: SESSION_KEY });
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast('Password changed');
    },
  });

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    setFormError('');
    if (form.newPassword.length < MIN_PASSWORD) return setFormError(`Use at least ${MIN_PASSWORD} characters.`);
    if (form.newPassword !== form.confirm) return setFormError('The new passwords do not match.');
    mutation.mutate({ currentPassword: form.currentPassword, newPassword: form.newPassword, revokeOtherSessions: form.revokeOtherSessions });
  };

  const error = formError || mutation.error?.message;
  return (
    <section className="panel">
      <h2>Change password</h2>
      <form onSubmit={submit} noValidate>
        <Field label="Current password" type="password" autoComplete="current-password" value={form.currentPassword} onChange={set('currentPassword')} required />
        <div className="row">
          <Field label="New password" type="password" autoComplete="new-password" value={form.newPassword} onChange={set('newPassword')} required />
          <Field label="Confirm new password" type="password" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} required />
        </div>
        <label className="check small">
          <input type="checkbox" checked={form.revokeOtherSessions} onChange={(e) => setForm((f) => ({ ...f, revokeOtherSessions: e.target.checked }))} />
          Sign out of all other devices
        </label>
        {error && <p className="error banner small">{error}</p>}
        <button type="submit" className="btn btn-sm" disabled={mutation.isPending || !form.currentPassword}>
          {mutation.isPending ? 'Saving…' : 'Update password'}
        </button>
      </form>
    </section>
  );
}

function Sessions({ currentToken }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [confirming, setConfirming] = useState(null); // session token or 'others'
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: listSessions, staleTime: 0 });

  const done = (message) => {
    setConfirming(null);
    queryClient.invalidateQueries({ queryKey: ['sessions'] });
    toast(message);
  };
  const revokeOne = useMutation({ mutationFn: revokeSession, onSuccess: () => done('Device signed out') });
  const revokeOthers = useMutation({ mutationFn: revokeOtherSessions, onSuccess: () => done('Signed out of all other devices') });

  const list = [...(sessions.data ?? [])].sort((a, b) =>
    a.token === currentToken ? -1 : b.token === currentToken ? 1 : new Date(b.updatedAt) - new Date(a.updatedAt)
  );
  const others = list.filter((s) => s.token !== currentToken).length;
  const error = sessions.error ?? revokeOne.error ?? revokeOthers.error;

  return (
    <section className="panel">
      <h2>Where you're signed in</h2>
      <p className="muted small">Sessions last 7 days and renew while you use the store. Sign out any device you don't recognise.</p>
      {sessions.isPending ? (
        <Spinner label="Loading sessions…" />
      ) : (
        <ul className="sessions">
          {list.map((s) => {
            const current = s.token === currentToken;
            return (
              <li key={s.id} className="session-row">
                <span className="session-icon" aria-hidden="true">{/Mobile|Android|iPhone/i.test(s.userAgent ?? '') ? '📱' : '💻'}</span>
                <span className="session-meta">
                  <strong>{describeDevice(s.userAgent)} {current && <span className="status placed">This device</span>}</strong>
                  <span className="muted small">
                    {s.ipAddress && !/^[0:]+$/.test(s.ipAddress) ? `${s.ipAddress} · ` : ''}
                    Signed in {formatDateTime(s.createdAt)} · expires {formatDateTime(s.expiresAt)}
                  </span>
                </span>
                {!current && (confirming === s.token ? (
                  <span className="session-actions">
                    <button type="button" className="btn btn-danger btn-sm" disabled={revokeOne.isPending} onClick={() => revokeOne.mutate(s.token)}>Sign out</button>
                    <button type="button" className="btn btn-sm" onClick={() => setConfirming(null)}>Keep</button>
                  </span>
                ) : (
                  <button type="button" className="btn btn-sm" onClick={() => setConfirming(s.token)}>Sign out…</button>
                ))}
              </li>
            );
          })}
        </ul>
      )}
      {error && <p className="error small">{error.message}</p>}
      {others > 0 && (confirming === 'others' ? (
        <div className="confirm-cancel">
          <p className="small">Sign out of {others} other device{others === 1 ? '' : 's'}?</p>
          <button type="button" className="btn btn-danger btn-sm" disabled={revokeOthers.isPending} onClick={() => revokeOthers.mutate()}>Yes, sign them out</button>
          <button type="button" className="btn btn-sm cancel-keep" onClick={() => setConfirming(null)}>Cancel</button>
        </div>
      ) : (
        <button type="button" className="btn btn-block" onClick={() => setConfirming('others')}>Sign out of all other devices</button>
      ))}
    </section>
  );
}
