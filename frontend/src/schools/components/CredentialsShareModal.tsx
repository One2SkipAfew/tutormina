import { useState } from 'react';
import { Copy, Download, Mail, MessageSquare, Printer, Send, Smartphone } from 'lucide-react';
import { sendCredentialsEmail } from '../lib/api';
import { brandStyle } from '../lib/brand';
import type { BrandInput } from '../lib/brand';
import { schoolsUrl } from '../lib/host';
import type { AccountCredentials } from '../lib/types';
import { Modal, useToast } from './ui';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizePhoneDigits(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits.slice(1);
  if (digits.startsWith('0') && digits.length === 10) return `27${digits.slice(1)}`;
  return digits.replace(/\D/g, '');
}

export function buildCredentialsMessage(credentials: AccountCredentials, schoolName: string): string {
  const loginUrl = schoolsUrl('/signin');
  const firstName = credentials.full_name.split(/\s+/)[0] || '';
  if (credentials.isReset) {
    return `Hi ${firstName},\n\nYour password for ${schoolName} on TutorMina Schools has been reset.\n\nSign in here: ${loginUrl}\nUsername: ${credentials.username}\nTemporary Password: ${credentials.password}\n\nYou will be prompted to set your own personal password when you sign in.`;
  }
  return `Hi ${firstName},\n\nWelcome to ${schoolName}! Your TutorMina Schools account (${credentials.roleLabel}) is ready.\n\nSign in here: ${loginUrl}\nUsername: ${credentials.username}\nTemporary Password: ${credentials.password}\n\nSign in directly with these details — you’ll be prompted to choose your own password on first login.`;
}

export default function CredentialsShareModal({
  credentials,
  schoolId,
  schoolName,
  extraAccounts,
  onClose,
  brand,
  celebrate = false,
}: {
  credentials: AccountCredentials;
  schoolId: string;
  schoolName: string;
  extraAccounts?: AccountCredentials[];
  onClose: () => void;
  /** The school's identity, so this screen uses its colours and emblem. */
  brand?: BrandInput;
  /** Show the welcome banner (used right after school setup). */
  celebrate?: boolean;
}) {
  const toast = useToast();
  const allAccounts = [credentials, ...(extraAccounts ?? [])];
  const [activeIdx, setActiveIdx] = useState(0);
  const current = allAccounts[activeIdx] ?? credentials;
  const [sendingEmail, setSendingEmail] = useState(false);
  const [sentMap, setSentMap] = useState<Record<number, boolean>>({});

  const loginUrl = schoolsUrl('/signin');
  const message = buildCredentialsMessage(current, schoolName);
  const waDigits = normalizePhoneDigits(current.phone);
  const waHref = `https://wa.me/${waDigits}?text=${encodeURIComponent(message)}`;
  const smsHref = `sms:${current.phone ? encodeURIComponent(current.phone) : ''}?body=${encodeURIComponent(message)}`;
  const mailSubject = current.isReset
    ? `Your updated ${schoolName} login details`
    : `Your ${schoolName} TutorMina Schools login details`;
  const mailtoHref = `mailto:${encodeURIComponent(current.email ?? '')}?subject=${encodeURIComponent(mailSubject)}&body=${encodeURIComponent(message)}`;

  const copyText = (value: string, label: string) => {
    navigator.clipboard.writeText(value).then(
      () => toast.success(`${label} copied.`),
      () => toast.error('Could not copy to clipboard.'),
    );
  };

  const downloadSlip = () => {
    const combined = allAccounts.map(a => buildCredentialsMessage(a, schoolName)).join('\n\n---\n\n');
    const blob = new Blob([combined + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${current.username.replace(/[^a-z0-9._-]/gi, '_')}-login.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printSlip = () => {
    const win = window.open('', '_blank', 'width=680,height=560');
    if (!win) return toast.error('Please allow pop-ups to print the login card.');
    const cardsHtml = allAccounts.map(acc => `
      <div class="card">
        <h1>${escapeHtml(schoolName)}</h1>
        <p class="sub">TutorMina Schools · ${escapeHtml(acc.full_name)} (${escapeHtml(acc.roleLabel)})</p>
        <div class="row"><span class="label">Sign-in link</span><span class="val">${escapeHtml(loginUrl)}</span></div>
        <div class="row"><span class="label">Username</span><span class="val">${escapeHtml(acc.username)}</span></div>
        <div class="row"><span class="label">Temporary Password</span><span class="val">${escapeHtml(acc.password)}</span></div>
        <p class="foot">Sign in directly with the username and temporary password above — you will set your own password on first login.</p>
      </div>
    `).join('');
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(schoolName)} — Login Cards</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; padding: 28px; color: #1f2933; }
    .card { border: 2px solid #2f6f4f; border-radius: 14px; padding: 22px 26px; max-width: 480px; margin: 0 auto 20px; page-break-inside: avoid; }
    h1 { margin: 0 0 4px; color: #2f6f4f; font-size: 21px; }
    .sub { margin: 0 0 16px; color: #52606d; font-size: 14px; }
    .row { display: flex; justify-content: space-between; gap: 12px; padding: 9px 0; border-bottom: 1px solid #e4ebe7; }
    .row:last-of-type { border-bottom: 0; }
    .label { color: #52606d; font-size: 14px; }
    .val { font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 15px; word-break: break-all; }
    .foot { margin-top: 14px; font-size: 12.5px; color: #52606d; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  ${cardsHtml}
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  const sendDirectEmail = async () => {
    if (!current.email) return;
    setSendingEmail(true);
    try {
      await sendCredentialsEmail({
        school_id: schoolId,
        to: current.email,
        full_name: current.full_name,
        role_label: current.roleLabel,
        username: current.username,
        password: current.password,
        login_url: loginUrl,
        is_reset: current.isReset,
      });
      setSentMap(prev => ({ ...prev, [activeIdx]: true }));
      toast.success(`Login details emailed to ${current.email}.`);
    } catch (err) {
      toast.error(err);
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <Modal
      title={current.isReset ? 'Temporary password ready' : allAccounts.length > 1 ? `Accounts created (${allAccounts.length})` : 'Account created'}
      onClose={onClose}
      wide
      footer={<button className="sch-btn sch-btn-primary" onClick={onClose}>Done</button>}
    >
      {allAccounts.length > 1 && (
        <div className="sch-tabs" style={{ marginBottom: '.75rem' }}>
          {allAccounts.map((acc, idx) => (
            <button key={idx} type="button" className={activeIdx === idx ? 'active' : ''} onClick={() => setActiveIdx(idx)}>
              {acc.roleLabel}: {acc.full_name}
            </button>
          ))}
        </div>
      )}

      {celebrate && (
        <div className="sch-celebrate" style={brandStyle(brand)}>
          <div className="sch-celebrate-emblem">
            {brand?.logo_url ? <img src={brand.logo_url} alt="" /> : <span>{schoolName.charAt(0)}</span>}
          </div>
          <div>
            <strong>Welcome to {schoolName}!</strong>
            <span>Your school is set up. Share each login below, and everyone can start with their own password.</span>
          </div>
        </div>
      )}

      <p style={{ marginTop: 0 }}>
        Share these login details with <strong>{current.full_name}</strong> ({current.roleLabel}). They will be prompted to create their own password when they first sign in.
      </p>

      <div className="sch-cred-box">
        <div className="sch-cred-row">
          <span>Sign-in link</span>
          <code>{loginUrl}</code>
          <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => copyText(loginUrl, 'Sign-in link')}><Copy size={16} /> Copy</button>
        </div>
        <div className="sch-cred-row">
          <span>Username</span>
          <code>{current.username}</code>
          <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => copyText(current.username, 'Username')}><Copy size={16} /> Copy</button>
        </div>
        <div className="sch-cred-row">
          <span>Temp password</span>
          <code>{current.password}</code>
          <button type="button" className="sch-btn sch-btn-ghost sch-btn-sm" onClick={() => copyText(current.password, 'Password')}><Copy size={16} /> Copy</button>
        </div>
      </div>

      <div className="sch-share">
        <a className="sch-btn sch-btn-whatsapp" href={waHref} target="_blank" rel="noreferrer"><MessageSquare size={18} /> WhatsApp</a>
        <a className="sch-btn sch-btn-ghost" href={smsHref}><Smartphone size={18} /> SMS</a>
        <a className="sch-btn sch-btn-ghost" href={mailtoHref}><Mail size={18} /> Email app</a>
        {current.email && (
          <button type="button" className="sch-btn sch-btn-primary" onClick={sendDirectEmail} disabled={sendingEmail || !!sentMap[activeIdx]}>
            <Send size={18} /> {sentMap[activeIdx] ? 'Email sent' : sendingEmail ? 'Sending…' : 'Send email now'}
          </button>
        )}
        <button type="button" className="sch-btn sch-btn-ghost" onClick={() => copyText(message, 'Login message')}><Copy size={18} /> Copy message</button>
        <button type="button" className="sch-btn sch-btn-ghost" onClick={printSlip}><Printer size={18} /> Print card{allAccounts.length > 1 ? 's' : ''}</button>
        <button type="button" className="sch-btn sch-btn-ghost" onClick={downloadSlip}><Download size={18} /> Download .txt</button>
      </div>
    </Modal>
  );
}
