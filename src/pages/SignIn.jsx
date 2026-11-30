import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { signIn } from '../services/auth';
import { safeNext, useAuthTransitions, useSession } from '../utils/useSession';
import { useToast } from '../context/ToastContext';
import Field from '../components/Field';

export default function SignIn() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useSession();
  const { afterSignIn } = useAuthTransitions();
  const [form, setForm] = useState({ email: '', password: '', rememberMe: true });

  const mutation = useMutation({
    mutationFn: signIn,
    onSuccess: async (data) => {
      await afterSignIn();
      toast(`Welcome back, ${data.user.name}`);
      navigate(next, { replace: true });
    },
  });

  if (user && !mutation.isPending && !mutation.isSuccess) return <Navigate to={next} replace />;

  const submit = (e) => {
    e.preventDefault();
    mutation.mutate(form);
  };
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <div className="auth-card">
      <h1>Sign in</h1>
      <p className="muted">See your orders on every device and check out faster.</p>
      <form onSubmit={submit}>
        <Field label="Email" type="email" autoComplete="email" value={form.email} onChange={set('email')} required />
        <Field label="Password" type="password" autoComplete="current-password" value={form.password} onChange={set('password')} required />
        <div className="auth-row">
          <label className="check">
            <input type="checkbox" checked={form.rememberMe} onChange={(e) => setForm((f) => ({ ...f, rememberMe: e.target.checked }))} />
            Keep me signed in
          </label>
          <Link to="/forgot-password" className="small">Forgot password?</Link>
        </div>
        {mutation.error && <p className="error banner small">{mutation.error.message}</p>}
        <button type="submit" className="btn btn-primary btn-block" disabled={mutation.isPending}>
          {mutation.isPending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className="center small">New to VoltCart? <Link to={`/signup?next=${encodeURIComponent(next)}`}>Create an account</Link></p>
    </div>
  );
}
