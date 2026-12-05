import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { authApi } from '../../services/authApi';
import Input from '../../components/common/Input';
import Button from '../../components/common/Button';
import AuthShell, { TextLink } from './AuthShell';

export default function ResetPasswordPage() {
  const params = useParams();
  const navigate = useNavigate();
  // Read the token once, from the fragment (#token) or an older /reset-password/:token link.
  const [token] = useState(() => decodeURIComponent(window.location.hash.slice(1)) || params.token || '');

  // Drop the token from the address bar and history so it isn't left behind or shared.
  useEffect(() => {
    if (window.location.hash || params.token) {
      window.history.replaceState(window.history.state, '', '/reset-password');
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!token) {
      setError('This reset link is missing its token. Request a new link.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await authApi.resetPassword({ token, password, confirmPassword });
      setSuccess(true);
      setTimeout(() => navigate('/login'), 2000);
    } catch (err) {
      setError(err.message || 'Password reset failed or token expired.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Choose a new password"
      subtitle={success ? null : 'Use at least 8 characters. You will be signed out of other sessions.'}
      footer={<TextLink to="/login">Back to sign in</TextLink>}
    >
      {success ? (
        <div className="alert-success" role="status">
          Password updated. Taking you to sign in…
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          {error && <div className="alert-error" role="alert">{error}</div>}

          <Input
            label="New password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoFocus
          />

          <Input
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />

          <Button type="submit" variant="primary" loading={loading} className="w-full">
            Update password
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
