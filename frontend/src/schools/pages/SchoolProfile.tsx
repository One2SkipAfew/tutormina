import { useState } from 'react';
import type { FormEvent } from 'react';
import { Award, Eye, EyeOff, KeyRound, Shield, Upload, User } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import {
  ROLE_LABELS, completeFirstLoginPasswordReset, describeScope, initials,
  updateSchoolAccount, uploadSchoolPhoto, viewDisplayLabel,
} from '../lib/api';
import { Badge, Field, PageHeader, useToast } from '../components/ui';

export default function SchoolProfile() {
  const { user } = useAuth();
  const { school, member, assignments, cohorts, view, isStaff, isClassRep, refresh } = useSchool();
  const toast = useToast();

  const [fullName, setFullName] = useState(member?.full_name ?? '');
  const [email, setEmail] = useState(member?.email ?? '');
  const [phone, setPhone] = useState(member?.phone ?? '');
  const [avatarUrl, setAvatarUrl] = useState(member?.avatar_url ?? '');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingInfo, setSavingInfo] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [savingPw, setSavingPw] = useState(false);

  if (!school || !user) return null;

  const titleLabel = viewDisplayLabel(view, member?.member_title);

  const handlePhotoUpload = async (file: File | null) => {
    if (!file || !isStaff) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadSchoolPhoto(school.id, file);
      setAvatarUrl(url);
      toast.success('Photo uploaded — click Save profile.');
    } catch (err) {
      toast.error(err);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingInfo(true);
    try {
      await updateSchoolAccount(user.id, {
        school_id: school.id,
        ...(isStaff ? { full_name: fullName.trim(), avatar_url: avatarUrl } : {}),
        email: email.trim(),
        phone: phone.trim(),
      });
      await refresh();
      toast.success(isStaff ? 'Profile updated.' : 'Contact information updated.');
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingInfo(false);
    }
  };

  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) return toast.error('New password must be at least 8 characters.');
    if (newPassword !== confirmPassword) return toast.error('Passwords do not match.');
    setSavingPw(true);
    try {
      await completeFirstLoginPasswordReset(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password updated.');
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <div className="sch-page">
      <PageHeader
        icon={<User size={28} />}
        title="My Profile"
        subtitle={
          isStaff
            ? 'Manage your profile details, headshot, and password.'
            : 'View your school profile and update your contact details or password.'
        }
      />

      <section className="sch-card">
        <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <span className="sch-avatar" style={{ width: '64px', height: '64px', fontSize: '1.25rem' }}>
            {avatarUrl
              ? <img src={avatarUrl} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
              : initials(member?.full_name || member?.username || '')}
          </span>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.25rem' }}>{member?.full_name || member?.username}</h2>
            <div className="sch-chips" style={{ marginTop: '.35rem' }}>
              <Badge tone="role"><Shield size={13} /> Title: {titleLabel}</Badge>
              {isClassRep && <Badge tone="role"><Award size={13} /> Class Representative</Badge>}
              {member?.username && <Badge>@{member.username}</Badge>}
            </div>
          </div>
          {isStaff && (
            <label className="sch-btn sch-btn-ghost sch-btn-sm" style={{ marginLeft: 'auto', cursor: 'pointer' }}>
              <Upload size={16} /> {uploadingPhoto ? 'Uploading…' : 'Change photo'}
              <input type="file" accept="image/*" hidden disabled={uploadingPhoto} onChange={e => handlePhotoUpload(e.target.files?.[0] ?? null)} />
            </label>
          )}
        </div>

        <div className="sch-inset" style={{ marginBottom: '1rem' }}>
          <strong style={{ display: 'block', marginBottom: '.35rem' }}>School &amp; Assigned Roles</strong>
          <p className="sch-muted" style={{ margin: '0 0 .4rem' }}>{school.name}</p>
          <div className="sch-chips">
            {assignments.map(a => (
              <Badge key={a.id}>{ROLE_LABELS[a.role]} · {describeScope(a, cohorts)}</Badge>
            ))}
          </div>
        </div>

        <form onSubmit={saveProfile}>
          <div className="sch-grid-2">
            <Field label="Full Name" hint={!isStaff ? 'Managed by your teacher / school administrator.' : undefined}>
              <input value={fullName} onChange={e => setFullName(e.target.value)} disabled={!isStaff} />
            </Field>
            <Field label="Login Username">
              <input value={member?.username ? `@${member.username}` : '—'} disabled />
            </Field>
            <Field label="Contact Email Address">
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="your@email.com" />
            </Field>
            <Field label="Phone / WhatsApp Number">
              <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="082 000 0000" />
            </Field>
          </div>
          <button className="sch-btn sch-btn-primary" disabled={savingInfo}>
            {savingInfo ? 'Saving…' : isStaff ? 'Save profile' : 'Save contact details'}
          </button>
        </form>
      </section>

      <section className="sch-card">
        <h2 className="sch-card-title"><KeyRound size={20} /> Change Password</h2>
        <form onSubmit={savePassword}>
          <div className="sch-grid-2">
            <Field label="New password" hint="At least 8 characters.">
              <div className="sch-password-row">
                <input
                  type={showPw ? 'text' : 'password'}
                  minLength={8}
                  required
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                />
                <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setShowPw(v => !v)}>
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </Field>
            <Field label="Confirm new password">
              <div className="sch-password-row">
                <input
                  type={showConfirm ? 'text' : 'password'}
                  minLength={8}
                  required
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                />
                <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => setShowConfirm(v => !v)}>
                  {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </Field>
          </div>
          <button className="sch-btn sch-btn-primary" disabled={savingPw}>
            {savingPw ? 'Updating password…' : 'Update password'}
          </button>
        </form>
      </section>
    </div>
  );
}
