import { useState, useEffect, useCallback } from 'react';
import { getRoleDisplayName } from '../../../types/lms';
import {
  getPendingApplications,
  getApplicationDetail,
  reviewApplication,
  getPendingSchoolApplications,
  reviewSchoolApplication,
  type ApplicationSummary,
  type ApplicationDetail,
  type SchoolApplicationSummary,
  type SchoolAddressLines,
} from '../../../lib/admin';
import '../../../styles/admin.css';
import '../../../styles/messaging.css';
import '../../../styles/vetting.css';

function formatAddress(addr?: SchoolAddressLines | null): string {
  if (!addr) return '—';
  const parts = [addr.street, addr.suburb, addr.city, addr.code].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : '—';
}

export default function Applications() {
  const [applications, setApplications] = useState<ApplicationSummary[]>([]);
  const [schoolApps, setSchoolApps] = useState<SchoolApplicationSummary[]>([]);
  const [filter, setFilter] = useState<'all' | 'professionals' | 'schools'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ApplicationDetail | null>(null);
  const [selectedSchool, setSelectedSchool] = useState<SchoolApplicationSummary | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadApplications = useCallback(async () => {
    setLoading(true);
    try {
      const [pros, schools] = await Promise.all([
        getPendingApplications(),
        getPendingSchoolApplications(),
      ]);
      setApplications(pros);
      setSchoolApps(schools);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load applications');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadApplications(); }, [loadApplications]);

  const openDetail = async (id: string) => {
    setSelectedSchool(null);
    setSelectedId(id);
    setReason('');
    setLoadingDetail(true);
    try {
      setDetail(await getApplicationDetail(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load application detail');
    } finally {
      setLoadingDetail(false);
    }
  };

  const openSchoolDetail = (school: SchoolApplicationSummary) => {
    setSelectedId(null);
    setDetail(null);
    setReason('');
    setSelectedSchool(school);
  };

  const handleDecision = async (decision: 'approved' | 'declined') => {
    if (!selectedId) return;
    if (decision === 'declined' && !reason.trim()) {
      setError('A reason is required when declining an application.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await reviewApplication(selectedId, decision, reason.trim() || undefined);
      setSelectedId(null);
      setDetail(null);
      await loadApplications();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit decision');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSchoolDecision = async (decision: 'approved' | 'declined') => {
    if (!selectedSchool) return;
    if (decision === 'declined' && !reason.trim()) {
      setError('A reason is required when declining a school application.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await reviewSchoolApplication(selectedSchool.id, decision, reason.trim() || undefined);
      setSelectedSchool(null);
      await loadApplications();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit school decision');
    } finally {
      setSubmitting(false);
    }
  };

  const showPros = filter === 'all' || filter === 'professionals';
  const showSchools = filter === 'all' || filter === 'schools';
  const totalVisible = (showPros ? applications.length : 0) + (showSchools ? schoolApps.length : 0);

  return (
    <div className="admin-page">
      <h2>Pending Applications</h2>
      <p className="admin-page-subtitle">
        Review and approve or decline pending Tutor, Coach, and TutorMina Schools registration applications.
      </p>

      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
        <button
          className={`btn btn-sm ${filter === 'all' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setFilter('all')}
        >
          All ({applications.length + schoolApps.length})
        </button>
        <button
          className={`btn btn-sm ${filter === 'professionals' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setFilter('professionals')}
        >
          Tutors &amp; Coaches ({applications.length})
        </button>
        <button
          className={`btn btn-sm ${filter === 'schools' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setFilter('schools')}
        >
          Schools ({schoolApps.length})
        </button>
      </div>

      {error && <div className="admin-error">{error}</div>}

      {loading ? (
        <p>Loading...</p>
      ) : totalVisible === 0 ? (
        <p className="admin-empty-state">No pending applications right now.</p>
      ) : (
        <div className="admin-list">
          {showSchools && schoolApps.map((sch) => {
            const contact = sch.primary_contact ?? {};
            const initials = sch.name.split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase()).join('');
            return (
              <div key={`school-${sch.id}`} className="admin-list-row" onClick={() => openSchoolDetail(sch)}>
                <div className="admin-list-row-avatar">
                  {contact.photo_url ? <img src={contact.photo_url} alt="" /> : <span>{initials}</span>}
                </div>
                <div style={{ flex: 1 }}>
                  <strong>{sch.name}</strong>
                  {sch.trading_name && sch.trading_name !== sch.name && (
                    <span style={{ color: 'var(--color-text-muted)', marginLeft: '0.4rem', fontSize: '0.9rem' }}>
                      (Trading as {sch.trading_name})
                    </span>
                  )}
                  <div className="admin-list-row-meta">
                    TutorMina School ({sch.school_phase === 'high' ? 'High School · Gr 8–12' : 'Primary School · Gr 000–7'})
                    {' · '}
                    {sch.ownership_type === 'public' ? `EMIS: ${sch.emis_or_reg_number ?? '—'}` : `Reg: ${sch.emis_or_reg_number ?? '—'}`}
                    {' · '}
                    {sch.email}
                  </div>
                </div>
                <button className="btn btn-outline btn-sm">View school application</button>
              </div>
            );
          })}

          {showPros && applications.map((app) => (
            <div key={app.id} className="admin-list-row" onClick={() => openDetail(app.id)}>
              <div className="admin-list-row-avatar">
                {app.provider_details?.avatar_url
                  ? <img src={app.provider_details.avatar_url} alt="" />
                  : <span>{app.first_name[0]}{app.last_name[0]}</span>}
              </div>
              <div style={{ flex: 1 }}>
                <strong>{app.first_name} {app.last_name}</strong>
                <div className="admin-list-row-meta">{getRoleDisplayName(app.role)} &middot; {app.email}</div>
              </div>
              <button className="btn btn-outline btn-sm">View application</button>
            </div>
          ))}
        </div>
      )}

      {selectedId && (
        <div className="modal-overlay" onClick={() => setSelectedId(null)}>
          <div className="modal-content admin-detail-modal" onClick={(e) => e.stopPropagation()}>
            {loadingDetail || !detail ? (
              <p>Loading...</p>
            ) : (
              <>
                <h3>{detail.profile.first_name} {detail.profile.last_name} — {getRoleDisplayName(detail.profile.role)} Application</h3>

                {detail.providerDetails?.avatar_url && (
                  <img src={detail.providerDetails.avatar_url} alt="" className="admin-detail-photo" />
                )}

                <h4>About</h4>
                <p>{detail.providerDetails?.bio || '—'}</p>

                <h4>Specialities</h4>
                <div className="vetting-tag-list">
                  {(detail.providerDetails?.specialties ?? []).map((s) => (
                    <span key={s} className="vetting-tag">{s}</span>
                  ))}
                  {!(detail.providerDetails?.specialties ?? []).length && <span>—</span>}
                </div>

                <h4>Details</h4>
                <ul className="admin-detail-facts">
                  <li>Years of experience: {detail.providerDetails?.years_of_experience ?? '—'}</li>
                  <li>Location: {detail.providerDetails?.location ?? '—'}</li>
                  <li>Phone: {detail.providerDetails?.phone_number ?? '—'}</li>
                  <li>Preferred contact: {detail.providerDetails?.contact_preference ?? '—'}</li>
                  <li>Delivery: {[detail.providerDetails?.offers_virtual && 'Virtual', detail.providerDetails?.offers_in_person && 'In-person'].filter(Boolean).join(', ') || '—'}</li>
                  <li>Qualifications overview: {detail.providerDetails?.qualifications || '—'}</li>
                  <li>
                    Qualifications document:{' '}
                    {detail.providerDetails?.qualifications_file_url ? (
                      <a href={detail.providerDetails.qualifications_file_url} target="_blank" rel="noopener noreferrer">
                        View / Download
                      </a>
                    ) : '—'}
                  </li>
                </ul>

                <h4>Work history</h4>
                {detail.workExperiences.length === 0 ? <p>—</p> : detail.workExperiences.map((we) => (
                  <div key={we.id} className="vetting-list-item">
                    <div>
                      <strong>{we.title}</strong> at {we.company}
                      <div className="vetting-list-item-meta">{we.start_date ?? '—'} to {we.end_date ?? 'Present'}</div>
                      {we.description && <p>{we.description}</p>}
                    </div>
                  </div>
                ))}

                <h4>References</h4>
                {detail.references.length === 0 ? <p>—</p> : detail.references.map((r) => (
                  <div key={r.id} className="vetting-list-item">
                    <div>
                      <strong>{r.reference_name}</strong> {r.relationship && `(${r.relationship})`}
                      <div className="vetting-list-item-meta">{r.contact_info}</div>
                      {r.comment && <p>{r.comment}</p>}
                    </div>
                  </div>
                ))}

                <h4>Decision reason (required to decline, shared with the applicant)</h4>
                <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />

                <div className="admin-detail-actions">
                  <button className="btn btn-outline" onClick={() => setSelectedId(null)} disabled={submitting}>Cancel</button>
                  <button className="btn admin-btn-decline" onClick={() => handleDecision('declined')} disabled={submitting}>Decline</button>
                  <button className="btn btn-primary" onClick={() => handleDecision('approved')} disabled={submitting}>Approve</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {selectedSchool && (
        <div className="modal-overlay" onClick={() => setSelectedSchool(null)}>
          <div className="modal-content admin-detail-modal" onClick={(e) => e.stopPropagation()}>
            <h3>{selectedSchool.name} — School Registration Application</h3>

            <h4>School Registration Details</h4>
            <ul className="admin-detail-facts">
              <li><strong>School Registered Name:</strong> {selectedSchool.name}</li>
              <li><strong>Trading As Name:</strong> {selectedSchool.trading_name || selectedSchool.name}</li>
              <li><strong>School Phase:</strong> {selectedSchool.school_phase === 'high' ? 'High School (Grades 8–12)' : 'Primary School (Grades 000–7)'}</li>
              <li>
                <strong>{selectedSchool.ownership_type === 'public' ? 'Public School — DBE EMIS Number:' : 'Private School — Registration Number:'}</strong>{' '}
                {selectedSchool.emis_or_reg_number || '—'}
              </li>
              <li><strong>Office Number:</strong> {selectedSchool.office_phone || '—'}</li>
              <li><strong>Administrator’s Number:</strong> {selectedSchool.admin_phone || '—'}</li>
              <li><strong>School Email Address:</strong> {selectedSchool.email || '—'}</li>
              <li><strong>Street Address:</strong> {formatAddress(selectedSchool.street_address)}</li>
              <li>
                <strong>Postal Address:</strong>{' '}
                {selectedSchool.postal_same_as_street
                  ? `Same as street (${formatAddress(selectedSchool.street_address)})`
                  : formatAddress(selectedSchool.postal_address)}
              </li>
              <li>
                <strong>Registration Certificate:</strong>{' '}
                {selectedSchool.registration_cert_url ? (
                  <a href={selectedSchool.registration_cert_url} target="_blank" rel="noopener noreferrer">
                    View / Download Certificate
                  </a>
                ) : '—'}
              </li>
            </ul>

            <h4>Primary Contact / Administrator</h4>
            {selectedSchool.primary_contact?.photo_url && (
              <img src={selectedSchool.primary_contact.photo_url} alt="Primary Contact" className="admin-detail-photo" />
            )}
            <ul className="admin-detail-facts">
              <li>
                <strong>Full Name:</strong>{' '}
                {[selectedSchool.primary_contact?.first_name, selectedSchool.primary_contact?.last_name].filter(Boolean).join(' ') || '—'}
              </li>
              <li><strong>ID / Passport Number:</strong> {selectedSchool.primary_contact?.id_passport || '—'}</li>
              <li><strong>Administrator Email:</strong> {selectedSchool.primary_contact?.email || '—'}</li>
              <li><strong>Phone Number:</strong> {selectedSchool.primary_contact?.phone || selectedSchool.admin_phone || '—'}</li>
            </ul>

            <h4>Decision reason (required to decline, shared with the applicant)</h4>
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />

            <div className="admin-detail-actions">
              <button className="btn btn-outline" onClick={() => setSelectedSchool(null)} disabled={submitting}>Cancel</button>
              <button className="btn admin-btn-decline" onClick={() => handleSchoolDecision('declined')} disabled={submitting}>Decline</button>
              <button className="btn btn-primary" onClick={() => handleSchoolDecision('approved')} disabled={submitting}>Approve</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
