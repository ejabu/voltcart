import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { resetPassword } from '../services/auth';
import { useToast } from '../context/ToastContext';
import Field from '../components/Field';
import { MIN_PASSWORD } from './SignUp';

// Better Auth's emailed link (/api/auth/reset-password/:token) verifies the
// token and redirects here with ?token=… or ?error=INVALID_TOKEN.
export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const navigate = useNavigate();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [formError, setFormError] = useState('');

  const mutation = useMutation({
    mutationFn: resetPassword,
    onSuccess: () => {
      toast('Password updated. Please sign in.');
      navigate('/signin', { replace: true });
    },
  });

  if (!token || params.get('error')) {
    return (
      <div className="auth-card">
        <h1>Link expired</h1>
        <p>This reset link is invalid or has expired. Request a new one.</p>
        <Link to="/forgot-password" className="btn btn-primary btn-block">Request a new link</Link>
      </div>
    );
  }

  const submit = (e) => {
    e.preventDefault();
    setFormError('');
    if (password.length < MIN_PASSWORD) return setFormError(`Use at least ${MIN_PASSWORD} characters.`);
    if (password !== confirm) return setFormError('The passwords do not match.');
    mutation.mutate({ token, newPassword: password });
  };

  const error = formError || mutation.error?.message;
  return (
    <div className="auth-card">
      <h1>Choose a new password</h1>
      <p className="muted">You'll be signed out on every device.</p>
      <form onSubmit={submit} noValidate>
        <Field label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <Field label="Confirm new password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        {error && <p className="error banner small">{error}</p>}
        <button type="submit" className="btn btn-primary btn-block" disabled={mutation.isPending}>
          {mutation.isPending ? 'Saving…' : 'Update password'}
        </button>
      </form>
    </div>
  );
}
