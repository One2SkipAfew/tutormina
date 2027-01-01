import { useState } from 'react';
import type { CSSProperties } from 'react';
import { brandStyle } from '../lib/brand';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Check, ChevronDown, FolderOpen, Home, LibraryBig, Lightbulb, LogOut, MessageCircle, MoreHorizontal,
  Plus, School as SchoolIcon, Settings, Sparkles, Target, Trophy, User, Users, Video,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import NotificationBell from '../../components/shared/NotificationBell';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import { ROLE_LABELS, describeScope, initials, viewDisplayLabel } from '../lib/api';
import type { ViewMode } from '../lib/types';
import { Modal } from './ui';

interface NavItem { to: string; label: string; icon: LucideIcon }

const NAV: Record<ViewMode, NavItem[]> = {
  leader: [
    { to: '/app', label: 'Overview', icon: Home },
    { to: '/app/people', label: 'User & Role Management', icon: Users },
    { to: '/app/cohorts', label: 'Classes & Extra-Murals', icon: SchoolIcon },
    { to: '/app/student-library', label: 'Student Library', icon: LibraryBig },
    { to: '/app/learning-zone', label: 'Learning Zone', icon: Target },
    { to: '/app/live', label: 'Live Classes', icon: Video },
    { to: '/app/insights', label: 'AI Insights', icon: Lightbulb },
    { to: '/app/resources', label: 'Resources', icon: FolderOpen },
    { to: '/app/inbox', label: 'Messages', icon: MessageCircle },
    { to: '/app/settings', label: 'School Settings', icon: Settings },
    { to: '/app/profile', label: 'My Profile', icon: User },
  ],
  teacher: [
    { to: '/app', label: 'Overview', icon: Home },
    { to: '/app/profile', label: 'My Profile', icon: User },
    { to: '/app/inbox', label: 'Messages', icon: MessageCircle },
    { to: '/app/resources', label: 'Resources', icon: FolderOpen },
    { to: '/app/teachers-room', label: 'Teacher’s Room', icon: Sparkles },
    { to: '/app/learning-zone', label: 'Learning Zone', icon: Target },
    { to: '/app/live', label: 'Live Classes', icon: Video },
    { to: '/app/insights', label: 'AI Insights', icon: Lightbulb },
    { to: '/app/cohorts', label: 'My Classes', icon: SchoolIcon },
    { to: '/app/student-library', label: 'Student Library', icon: LibraryBig },
  ],
  coach: [
    { to: '/app', label: 'Overview', icon: Home },
    { to: '/app/profile', label: 'My Profile', icon: User },
    { to: '/app/inbox', label: 'Messages', icon: MessageCircle },
    { to: '/app/resources', label: 'Resources', icon: FolderOpen },
    { to: '/app/teachers-room', label: 'Coach’s Room', icon: Sparkles },
    { to: '/app/learning-zone', label: 'Learning Zone', icon: Target },
    { to: '/app/live', label: 'Live Classes', icon: Video },
    { to: '/app/insights', label: 'AI Insights', icon: Lightbulb },
    { to: '/app/cohorts', label: 'My Extra-Murals', icon: Trophy },
    { to: '/app/student-library', label: 'Student Library', icon: LibraryBig },
  ],
  parent: [
    { to: '/app', label: 'Overview', icon: Home },
    { to: '/app/profile', label: 'My Profile', icon: User },
    { to: '/app/inbox', label: 'Messages', icon: MessageCircle },
    { to: '/app/resources', label: 'Resources', icon: FolderOpen },
    { to: '/app/learning-zone', label: 'Learning Zone', icon: Target },
    { to: '/app/live', label: 'Online Classes', icon: Video },
    { to: '/app/insights', label: 'AI Insights', icon: Lightbulb },
  ],
};

const SHORT: Record<string, string> = {
  'User & Role Management': 'Users',
  'Classes & Extra-Murals': 'Classes',
  'Teacher’s Room': 'Room',
  'Coach’s Room': 'Room',
  'Learning Zone': 'Syllabus',
  'School Settings': 'Settings',
  'My Profile': 'Profile',
  'My Classes': 'Classes',
  'My Extra-Murals': 'Teams',
};

export default function SchoolLayout() {
  const { signOut } = useAuth();
  const {
    school, member, view, views, setView, assignments, cohorts, schools,
    switchSchool, isSuperAdmin, isClassRep,
  } = useSchool();
  const [roleOpen, setRoleOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const items = NAV[view];
  const bottom = items.length <= 5 ? items : items.slice(0, 4);
  const overflow = items.length <= 5 ? [] : items.slice(4);
  const overflowActive = overflow.some(i => location.pathname.startsWith(i.to) && i.to !== '/app');

  const doSignOut = async () => { await signOut(); navigate('/'); };

  const customStyle: CSSProperties = brandStyle(school);

  const activeViewLabel = viewDisplayLabel(view, member?.member_title);

  return (
    <div className={`sch-shell sch-view-${view}`} style={customStyle}>
      <header className="sch-topbar">
        <div className="sch-topbar-brand">
          <img src={school?.logo_url || '/schools-logo.png'} alt="" style={{ borderRadius: '8px', objectFit: 'cover' }} />
          <div>
            <strong>{school?.trading_name || school?.name}</strong>
            <span>TutorMina Schools</span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '.65rem' }}>
          <NotificationBell />
          <button className="sch-role-switch" onClick={() => setRoleOpen(true)} aria-label="Change role view">
            <span className="sch-avatar">
              {member?.avatar_url
                ? <img src={member.avatar_url} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
                : initials(member?.full_name ?? '')}
            </span>
            <span className="sch-role-switch-text">
              <small>{isClassRep && view === 'parent' ? 'Class Rep' : 'Viewing as'}</small>
              <strong>{activeViewLabel}</strong>
            </span>
            <ChevronDown size={18} />
          </button>
        </div>
      </header>

      <div className="sch-body">
        <nav className="sch-sidebar" aria-label="Main">
          {items.map(i => (
            <NavLink key={i.to} to={i.to} end={i.to === '/app'} className="sch-side-link">
              <i.icon size={22} /> <span>{i.label}</span>
            </NavLink>
          ))}
          <button className="sch-side-link sch-side-signout" onClick={doSignOut}><LogOut size={22} /> <span>Sign out</span></button>
        </nav>

        <main className="sch-main">
          <Outlet />
        </main>
      </div>

      <nav className="sch-bottomnav" aria-label="Quick navigation">
        {bottom.map(i => (
          <NavLink key={i.to} to={i.to} end={i.to === '/app'} className="sch-bottom-link">
            <i.icon size={24} /> <span>{SHORT[i.label] ?? i.label}</span>
          </NavLink>
        ))}
        {overflow.length > 0 && (
          <button className={`sch-bottom-link ${overflowActive ? 'active' : ''}`} onClick={() => setMoreOpen(true)}>
            <MoreHorizontal size={24} /> <span>More</span>
          </button>
        )}
      </nav>

      {moreOpen && (
        <Modal title="More" onClose={() => setMoreOpen(false)}>
          <div className="sch-more-grid">
            {overflow.map(i => (
              <NavLink key={i.to} to={i.to} className="sch-tile" onClick={() => setMoreOpen(false)}>
                <i.icon size={28} /> <span>{i.label}</span>
              </NavLink>
            ))}
            <button className="sch-tile" onClick={doSignOut}><LogOut size={28} /> <span>Sign out</span></button>
          </div>
        </Modal>
      )}

      {roleOpen && (
        <Modal title="Account & Role View" onClose={() => setRoleOpen(false)}>
          <p className="sch-muted">
            Signed in as <strong>{member?.full_name || (member?.username ? `@${member.username}` : member?.email)}</strong>
            {member?.username && member?.full_name ? ` (@${member.username})` : ''}.
          </p>
          <div className="sch-role-list">
            {views.map(v => (
              <button
                key={v}
                className={`sch-role-option ${v === view ? 'active' : ''}`}
                onClick={() => { setView(v); setRoleOpen(false); navigate('/app'); }}
              >
                <span>
                  <strong>{viewDisplayLabel(v, member?.member_title)}</strong>
                  <small>
                    {assignments
                      .filter(a => (
                        v === 'leader'
                          ? a.role === 'admin' || a.role === 'super_admin'
                          : v === 'parent'
                            ? a.role === 'parent' || a.role === 'student' || a.role === 'class_rep'
                            : a.role === v
                      ))
                      .map(a => `${ROLE_LABELS[a.role]} — ${describeScope(a, cohorts)}`)
                      .join('; ')}
                  </small>
                </span>
                {v === view && <Check size={22} />}
              </button>
            ))}
          </div>

          {(schools.length > 1 || isSuperAdmin) && (
            <>
              <h3 className="sch-subhead">{schools.length > 1 ? 'Your schools' : 'Schools'}</h3>
              {schools.length > 1 && (
                <div className="sch-role-list">
                  {schools.map(s => (
                    <button
                      key={s.id}
                      className={`sch-role-option ${s.id === school?.id ? 'active' : ''}`}
                      onClick={() => { switchSchool(s.id); setRoleOpen(false); navigate('/app'); }}
                    >
                      <strong>{s.name}</strong>{s.id === school?.id && <Check size={22} />}
                    </button>
                  ))}
                </div>
              )}
              {isSuperAdmin && (
                <button
                  className="sch-btn sch-btn-ghost sch-btn-block"
                  style={{ marginBottom: '.75rem' }}
                  onClick={() => { setRoleOpen(false); navigate('/register'); }}
                >
                  <Plus size={18} /> Register another school
                </button>
              )}
            </>
          )}
          <button className="sch-btn sch-btn-ghost sch-btn-block" onClick={doSignOut}><LogOut size={20} /> Sign out</button>
        </Modal>
      )}
    </div>
  );
}
