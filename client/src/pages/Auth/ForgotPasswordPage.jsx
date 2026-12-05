import React, { useState } from 'react';
import { authApi } from '../../services/authApi';
import Input from '../../components/common/Input';
import Button from '../../components/common/Button';
import AuthShell, { TextLink } from './AuthShell';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      await authApi.forgotPassword({ email });
      setSubmitted(true);
    } catch (err) {
      setError(err.message || 'An error occurred.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title={submitted ? 'Check your inbox' : 'Reset your password'}
      subtitle={
        submitted
          ? null
          : "Enter the email you signed up with and we'll send you a link to choose a new password."
      }
      footer={<TextLink to="/login">Back to sign in</TextLink>}
    >
      {submitted ? (
        <div className="alert-success space-y-1" role="status">
          <p className="font-medium">Reset instructions sent.</p>
          <p className="text-text-muted">
            If an account exists for <span className="font-mono text-text-main">{email}</span>, a password reset link
            is on its way.
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          {error && <div className="alert-error" role="alert">{error}</div>}

          <Input
            label="Email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            required
            autoFocus
          />

          <Button type="submit" variant="primary" loading={loading} className="w-full">
            Send reset link
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
