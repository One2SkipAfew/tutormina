import { GraduationCap, Handshake, Calendar, LineChart } from 'lucide-react';
import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { getZoneColor } from '../../types/lms';
import { getMyStudents, type MyStudent } from '../../lib/students';
import { useModal } from '../../contexts/NotificationContext';
import StudentResourceAccessModal from '../../components/dashboard/StudentResourceAccessModal';

export default function MyStudents() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const role = profile?.role ?? 'customer';
  const zone = getZoneColor(role);
  const isCoach = role === 'coach';

  const [students, setStudents] = useState<MyStudent[]>([]);
  const [sessionsThisMonth, setSessionsThisMonth] = useState(0);
  const [loading, setLoading] = useState(true);
  const [accessTarget, setAccessTarget] = useState<MyStudent | null>(null);
  const { showModal } = useModal();

  const zoneColor = zone === 'tutor' ? 'var(--zone-tutor)' : zone === 'coach' ? 'var(--zone-coach)' : 'var(--zone-student)';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getMyStudents();
      setStudents(result.students);
      setSessionsThisMonth(result.sessionsThisMonth);
    } catch (err) {
      showModal({ type: 'error', title: 'Load Failed', message: err instanceof Error ? err.message : 'Failed to load students', buttons: [{ label: 'Try Again', variant: 'primary', onClick: 'dismiss' }] });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="animate-slide-up">
      <div className="dashboard-page-header">
        <h1 className="dashboard-page-title">
          {isCoach ? <span style={{display:'inline-flex',alignItems:'center',gap:'0.4rem'}}><Handshake size={28} /> My Clients</span> : <span style={{display:'inline-flex',alignItems:'center',gap:'0.4rem'}}><GraduationCap size={28} /> My Students</span>}
        </h1>
        <p className="dashboard-page-subtitle">
          {isCoach
            ? 'View and manage your coaching clients, track progress, and share resources.'
            : 'View and manage your students, track their progress, and provide feedback.'
          }
        </p>
      </div>



      {/* Stats */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-card-header">
            <div className={`stat-card-icon ${zone}`}>
              {isCoach ? <Handshake size={24} /> : <GraduationCap size={24} />}
            </div>
          </div>
          <div className="stat-card-value">{loading ? '—' : students.length}</div>
          <div className="stat-card-label">{isCoach ? 'Active Clients' : 'Active Students'}</div>
        </div>
        <div className="stat-card" role="button" tabIndex={0} onClick={() => navigate('/dashboard/calendar')} onKeyDown={(e) => { if (e.key === 'Enter') navigate('/dashboard/calendar'); }} style={{ cursor: 'pointer' }}>
          <div className="stat-card-header">
            <div className={`stat-card-icon ${zone}`}><Calendar size={24} /></div>
          </div>
          <div className="stat-card-value">{loading ? '—' : sessionsThisMonth}</div>
          <div className="stat-card-label">Sessions This Month</div>
        </div>
        <div className="stat-card" role="button" tabIndex={0} onClick={() => navigate('/dashboard/calendar')} onKeyDown={(e) => { if (e.key === 'Enter') navigate('/dashboard/calendar'); }} style={{ cursor: 'pointer' }}>
          <div className="stat-card-header">
            <div className={`stat-card-icon ${zone}`}><LineChart size={24} /></div>
          </div>
          <div className="stat-card-value">{loading ? '—' : students.reduce((sum, s) => sum + s.session_count, 0)}</div>
          <div className="stat-card-label">Total Sessions</div>
        </div>
      </div>

      {/* Student List */}
      <div className="content-panel">
        <div className="content-panel-header">
          <h3 className="content-panel-title">
            {isCoach ? 'Coaching Clients' : 'Students'}
          </h3>
        </div>
        <div className="content-panel-body">
          {loading ? (
            <p style={{ color: 'var(--color-text-muted)' }}>Loading...</p>
          ) : students.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">{isCoach ? <Handshake size={24} /> : <GraduationCap size={24} />}</div>
              <div className="empty-state-title">No {isCoach ? 'clients' : 'students'} yet</div>
              <div className="empty-state-text">
                {isCoach
                  ? 'Once clients book sessions with you, they\'ll appear here. You\'ll be able to share resources, track sessions, and monitor progress.'
                  : 'Once students book sessions with you, they\'ll appear here. You can share resources, track their learning journey, and provide tailored support.'
                }
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {students.map((s) => (
                <div key={s.id} className="student-row">
                  <div style={{
                    width: '40px', height: '40px', borderRadius: '50%', background: `${zoneColor}15`, color: zoneColor,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, flexShrink: 0,
                    backgroundImage: s.avatar_url ? `url(${s.avatar_url})` : undefined,
                    backgroundSize: 'cover', backgroundPosition: 'center',
                  }}>
                    {!s.avatar_url && `${s.first_name[0]}${s.last_name[0]}`}
                  </div>
                  <div className="student-info">
                    <div style={{ fontWeight: 600 }}>{s.first_name} {s.last_name}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>{s.email}</div>
                  </div>
                  <div className="student-meta">
                    <div>{s.session_count} session{s.session_count === 1 ? '' : 's'}</div>
                    {s.upcoming_session_date && (
                      <div>Next: {new Date(s.upcoming_session_date).toLocaleDateString()}</div>
                    )}
                  </div>
                  <div className="student-action" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-outline btn-sm"
                      onClick={() => navigate(`/dashboard/learning-zone?student=${encodeURIComponent(s.id)}`)}
                    >
                      Set syllabus
                    </button>
                    <button
                      className="btn btn-outline btn-sm"
                      onClick={() => setAccessTarget(s)}
                    >
                      Manage access
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {accessTarget && profile && (
        <StudentResourceAccessModal
          student={accessTarget}
          providerId={profile.id}
          onClose={() => setAccessTarget(null)}
        />
      )}
    </div>
  );
}
