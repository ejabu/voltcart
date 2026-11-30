import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { signUp } from '../services/auth';
import { safeNext, useAuthTransitions, useSession } from '../utils/useSession';
import { useToast } from '../context/ToastContext';
import Field from '../components/Field';

export const MIN_PASSWORD = 8;

export default function SignUp() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useSession();
  const { afterSignIn } = useAuthTransitions();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [formError, setFormError] = useState('');

  const mutation = useMutation({
    mutationFn: signUp,
    onSuccess: async (data) => {
      await afterSignIn();
      toast(`Welcome to VoltCart, ${data.user.name}!`);
      navigate(next, { replace: true });
    },
  });

  if (user && !mutation.isPending && !mutation.isSuccess) return <Navigate to={next} replace />;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    setFormError('');
    if (!form.name.trim()) return setFormError('Please enter your name.');
    if (form.password.length < MIN_PASSWORD) return setFormError(`Use at least ${MIN_PASSWORD} characters for your password.`);
    if (form.password !== form.confirm) return setFormError('The passwords do not match.');
    mutation.mutate({ name: form.name.trim(), email: form.email.trim(), password: form.password });
  };

  const error = formError || mutation.error?.message;
  return (
    <div className="auth-card">
      <h1>Create your account</h1>
      <p className="muted">Orders you already placed from this browser move into your account.</p>
      <form onSubmit={submit} noValidate>
        <Field label="Name" autoComplete="name" value={form.name} onChange={set('name')} required />
        <Field label="Email" type="email" autoComplete="email" value={form.email} onChange={set('email')} required />
        <Field label="Password" type="password" autoComplete="new-password" value={form.password} onChange={set('password')} hint={`At least ${MIN_PASSWORD} characters`} required />
        <Field label="Confirm password" type="password" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} required />
        {error && <p className="error banner small">{error}</p>}
        <button type="submit" className="btn btn-primary btn-block" disabled={mutation.isPending}>
          {mutation.isPending ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <p className="center small">Already have an account? <Link to={`/signin?next=${encodeURIComponent(next)}`}>Sign in</Link></p>
    </div>
  );
}
