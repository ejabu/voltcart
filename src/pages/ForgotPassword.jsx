import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { requestPasswordReset } from '../services/auth';
import Field from '../components/Field';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const mutation = useMutation({ mutationFn: requestPasswordReset });

  return (
    <div className="auth-card">
      <h1>Reset your password</h1>
      {mutation.isSuccess ? (
        <>
          <p>If an account exists for <strong>{email}</strong>, we've sent a link to reset its password. The link expires in an hour.</p>
          <p className="muted small">Demo store: no email is sent. In development the link is printed in the server console.</p>
          <Link to="/signin" className="btn btn-block">Back to sign in</Link>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); mutation.mutate(email.trim()); }}>
          <p className="muted">Enter the email you signed up with and we'll send you a reset link.</p>
          <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          {mutation.error && <p className="error banner small">{mutation.error.message}</p>}
          <button type="submit" className="btn btn-primary btn-block" disabled={mutation.isPending}>
            {mutation.isPending ? 'Sending…' : 'Send reset link'}
          </button>
          <p className="center small"><Link to="/signin">Back to sign in</Link></p>
        </form>
      )}
    </div>
  );
}
