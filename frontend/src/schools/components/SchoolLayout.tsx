import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Home, Users, School as SchoolIcon, BookOpen, FileText, FolderOpen, MessageCircle, Video, Sparkles,
  Settings, Baby, MoreHorizontal, LogOut, ChevronDown, Check, Trophy, Plus,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSchool } from '../context/SchoolContext';
import { VIEW_LABELS, ROLE_LABELS, describeScope, initials } from '../lib/api';
import type { ViewMode } from '../lib/types';
import { Modal } from './ui';

interface NavItem { to: string; label: string; icon: LucideIcon }

const NAV: Record<ViewMode, NavItem[]> = {
  leader: [
    { to: '/app', label: 'Home', icon: Home },
    { to: '/app/people', label: 'People & Accounts', icon: Users },
    { to: '/app/cohorts', label: 'Classes & Teams', icon: SchoolIcon },
    { to: '/app/courses', label: 'Courses & Marks', icon: BookOpen },
    { to: '/app/reports', label: 'Report Cards', icon: FileText },
    { to: '/app/resources', label: 'Notices & Files', icon: FolderOpen },
    { to: '/app/inbox', label: 'Messages', icon: MessageCircle },
    { to: '/app/live', label: 'Live Classes', icon: Video },
    { to: '/app/insights', label: 'AI Insights', icon: Sparkles },
    { to: '/app/settings', label: 'School Settings', icon: Settings },
  ],
  teacher: [
    { to: '/app', label: 'Home', icon: Home },
    { to: '/app/courses', label: 'Lessons & Marks', icon: BookOpen },
    { to: '/app/cohorts', label: 'My Classes', icon: SchoolIcon },
    { to: '/app/inbox', label: 'Messages', icon: MessageCircle },
    { to: '/app/reports', label: 'Report Cards', icon: FileText },
    { to: '/app/resources', label: 'Notices & Files', icon: FolderOpen },
    { to: '/app/live', label: 'Live Classes', icon: Video },
    { to: '/app/insights', label: 'AI Insights', icon: Sparkles },
  ],
  coach: [
    { to: '/app', label: 'Home', icon: Home },
    { to: '/app/cohorts', label: 'My Teams', icon: Trophy },
    { to: '/app/courses', label: 'Training & Results', icon: BookOpen },
    { to: '/app/inbox', label: 'Messages', icon: MessageCircle },
    { to: '/app/resources', label: 'Notices & Files', icon: FolderOpen },
    { to: '/app/live', label: 'Live Sessions', icon: Video },
    { to: '/app/insights', label: 'AI Insights', icon: Sparkles },
  ],
  parent: [
    { to: '/app', label: 'Home', icon: Home },
    { to: '/app/children', label: 'My Children', icon: Baby },
    { to: '/app/inbox', label: 'Messages', icon: MessageCircle },
    { to: '/app/resources', label: 'Notices', icon: FolderOpen },
    { to: '/app/live', label: 'Online Classes', icon: Video },
  ],
};

// One-word labels for the phone bottom bar.
const SHORT: Record<string, string> = {
  'People & Accounts': 'People', 'Classes & Teams': 'Classes', 'Courses & Marks': 'Marks', 'Report Cards': 'Reports',
  'Notices & Files': 'Notices', 'Live Classes': 'Live', 'AI Insights': 'Insights', 'School Settings': 'Settings',
  'Lessons & Marks': 'Marks', 'My Classes': 'Classes', 'My Teams': 'Teams', 'Training & Results': 'Training',
  'Live Sessions': 'Live', 'My Children': 'Children', 'Online Classes': 'Classes',
};

export default function SchoolLayout() {
  const { signOut } = useAuth();
  const { school, member, view, views, setView, assignments, cohorts, schools, switchSchool, isSuperAdmin } = useSchool();
  const [roleOpen, setRoleOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const items = NAV[view];
  // Phones get a bottom bar of up to 5 big buttons; anything beyond 4 moves into "More".
  const bottom = items.length <= 5 ? items : items.slice(0, 4);
  const overflow = items.length <= 5 ? [] : items.slice(4);
  const overflowActive = overflow.some(i => location.pathname.startsWith(i.to) && i.to !== '/app');

  const doSignOut = async () => { await signOut(); navigate('/'); };

  return (
    <div className={`sch-shell sch-view-${view}`}>
      <header className="sch-topbar">
        <div className="sch-topbar-brand">
          <img src="/logo.png?v=2" alt="" />
          <div>
            <strong>{school?.name}</strong>
            <span>TutorMina Schools</span>
          </div>
        </div>
        <button className="sch-role-switch" onClick={() => setRoleOpen(true)} aria-label="Change role view">
          <span className="sch-avatar">{initials(member?.full_name ?? '')}</span>
          <span className="sch-role-switch-text">
            <small>Viewing as</small>
            <strong>{VIEW_LABELS[view]}</strong>
          </span>
          <ChevronDown size={18} />
        </button>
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
        <Modal title="Your roles" onClose={() => setRoleOpen(false)}>
          <p className="sch-muted">
            Signed in as <strong>{member?.full_name || (member?.username ? `@${member.username}` : member?.email)}</strong>
            {member?.username && member?.full_name ? ` (@${member.username})` : ''}. Choose which view you want to use.
          </p>
          <div className="sch-role-list">
            {views.map(v => (
              <button key={v} className={`sch-role-option ${v === view ? 'active' : ''}`}
                onClick={() => { setView(v); setRoleOpen(false); navigate('/app'); }}>
                <span>
                  <strong>{VIEW_LABELS[v]}</strong>
                  <small>
                    {assignments
                      .filter(a => (v === 'leader' ? a.role === 'admin' || a.role === 'super_admin' : a.role === v))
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
                    <button key={s.id} className={`sch-role-option ${s.id === school?.id ? 'active' : ''}`}
                      onClick={() => { switchSchool(s.id); setRoleOpen(false); navigate('/app'); }}>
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
