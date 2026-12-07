import { useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import Modal from './Modal.jsx';
import { handleFormEnterAdvance } from './CustomSelect.jsx';
import { reportAlert } from '../utils/toastBus.js';

export default function PasswordModal({ user, onSave, onClose }) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setLocalError('');
    if (newPassword.length < 6) {
      reportAlert(setLocalError, 'Password must be at least 6 characters.', 'Password Validation');
      return;
    }
    if (newPassword !== confirmPassword) {
      reportAlert(setLocalError, 'Passwords do not match.', 'Password Validation');
      return;
    }
    setSaving(true);
    try {
      await onSave(newPassword);
      onClose();
    } catch (err) {
      reportAlert(setLocalError, err.message, 'Password Update Failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal label="Account Password Settings" onClose={onClose}>
      <div className="modal-header">
        <div className="modal-title-with-icon">
          <span className="tm-mono-icon-box is-sm" aria-hidden="true">
            <KeyRound size={16} strokeWidth={1.75} />
          </span>
          <h3>{user?.hasPassword ? 'Update Account Password' : 'Enable Email & Password Login'}</h3>
        </div>
        <button type="button" className="modal-close-icon-btn" onClick={onClose} aria-label="Close modal">
          <X size={16} strokeWidth={1.75} />
        </button>
      </div>
        <p style={{ margin: '0 0 16px', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
          Set a password for <strong>{user?.email}</strong> so you can log in with both Google OAuth and Email/Password.
        </p>

        {localError && (
          <div className="auth-error" role="alert">
            {localError}
          </div>
        )}

        <form
          className="auth-form"
          noValidate
          data-enter-skip-optional="true"
          onSubmit={handleSubmit}
          onKeyDown={(e) => handleFormEnterAdvance(e, { submitOnLast: true })}
        >
          <div className="auth-field">
            <label htmlFor="modal-new-password">New Password</label>
            <input
              id="modal-new-password"
              type="password"
              minLength={6}
              placeholder="At least 6 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>
          <div className="auth-field">
            <label htmlFor="modal-confirm-password">Confirm Password</label>
            <input
              id="modal-confirm-password"
              type="password"
              minLength={6}
              placeholder="Re-enter password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn-auth-submit" disabled={saving}>
            {saving ? 'Saving...' : 'Save Password'}
          </button>
        </form>
    </Modal>
  );
}
