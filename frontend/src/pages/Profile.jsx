import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { apiRequest, getStoredUser, updateStoredUser } from '../utils/api';

function Profile() {
  const storedUser = getStoredUser();

  const [fullName, setFullName] = useState(storedUser?.full_name || '');
  const [email] = useState(storedUser?.email || '');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  const displayName = fullName.trim() || storedUser?.full_name || 'SOC Analyst';
  const initial = displayName.charAt(0).toUpperCase() || 'U';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      setError('Full name is required.');
      return;
    }

    if (trimmedName.length > 100) {
      setError('Full name cannot exceed 100 characters.');
      return;
    }

    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/profile', {
        method: 'PUT',
        auth: true,
        body: { full_name: trimmedName },
      });

      if (data?.user) {
        updateStoredUser(data.user);
        setFullName(data.user.full_name);
      }
      setSuccess(data?.message || 'Profile updated successfully.');
    } catch (err) {
      setError(err.message || 'Could not update profile.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="profile-page">
      <div className="profile-back-bar">
        <Link to="/dashboard" className="profile-back-link">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to Dashboard</span>
        </Link>
      </div>

      <section className="profile-card" aria-label="Profile Management">
        <div className="profile-card-header">
          <div className="profile-avatar-lg" aria-hidden="true">
            {initial}
          </div>
          <div className="profile-header-meta">
            <h1 className="profile-heading">{displayName}</h1>
            <p className="profile-email-text">{email || 'No email available'}</p>
            <span className="profile-status-pill">Active</span>
          </div>
        </div>

        <div className="profile-card-body">
          <h2 className="profile-section-title">Profile Management</h2>
          <p className="profile-section-subtitle">
            Update the display name shown across your CyberScope account.
          </p>

          {error && (
            <div className="profile-alert profile-alert-error" role="alert">
              {error}
            </div>
          )}

          {success && (
            <div className="profile-alert profile-alert-success" role="status">
              {success}
            </div>
          )}

          <form className="profile-form" onSubmit={handleSubmit}>
            <div className="profile-field">
              <label htmlFor="profile-full-name" className="profile-label">
                Full Name
              </label>
              <input
                id="profile-full-name"
                type="text"
                className="profile-input"
                placeholder="Enter your name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                maxLength={100}
              />
            </div>

            <div className="profile-field">
              <label htmlFor="profile-email" className="profile-label">
                Active Email
              </label>
              <input
                id="profile-email"
                type="email"
                className="profile-input profile-input-readonly"
                value={email}
                readOnly
                disabled
              />
            </div>

            <div className="profile-actions">
              <button type="submit" className="profile-save-btn" disabled={loading}>
                {loading ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}

export default Profile;
