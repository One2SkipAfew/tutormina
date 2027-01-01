import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { LogOut, RefreshCw, School as SchoolIcon } from 'lucide-react';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import InactivityLogout from '../components/shared/InactivityLogout';
import { SchoolProvider, useSchool } from './context/SchoolContext';
import { Loading, ToastProvider } from './components/ui';
import SchoolLayout from './components/SchoolLayout';
import {
  ForcePasswordResetCard, Join, RegisterSchool, ResetPassword,
  SchoolApplicationStatusCard, SignIn,
} from './pages/Public';
import Landing from './pages/Landing';
import { PublicShell } from './components/PublicShell';
import { NotificationProvider } from '../contexts/NotificationContext';
import Contact from '../pages/Contact';
import Terms from '../pages/Terms';
import Privacy from '../pages/Privacy';
import OnboardingWizard from './pages/OnboardingWizard';
import Home from './pages/Home';
import People from './pages/People';
import Cohorts, { CohortDetail } from './pages/Cohorts';
import Courses, { CourseDetail, Markbook } from './pages/Courses';
import Reports, { ReportPrint } from './pages/Reports';
import Children, { ChildDetail } from './pages/Children';
import Resources from './pages/Resources';
import Inbox from './pages/Inbox';
import Live, { LiveRoom } from './pages/Live';
import Insights from './pages/Insights';
import Settings from './pages/Settings';
import SchoolProfile from './pages/SchoolProfile';
import SchoolLearningZone from './pages/SchoolLearningZone';
import TeachersRoom from './pages/TeachersRoom';
import StudentLibrary from './pages/StudentLibrary';
import type { ViewMode } from './lib/types';
import './schools.css';

/**
 * Signed in and attached to an approved, onboarded school — otherwise steps through:
 * 1. First-login forced password reset (when mustResetPassword is true)
 * 2. School application pending / declined status screen
 * 3. Initial first-login school setup wizard (when !onboarding_completed)
 */
function RequireSchool({ children }: { children: ReactNode }) {
  const { session, loading: authLoading, signOut } = useAuth();
  const { school, loading, refresh, mustResetPassword, isSuperAdmin } = useSchool();

  if (authLoading || (session && loading && !school)) {
    return <div className="sch-fullpage"><Loading label="Opening your school…" /></div>;
  }
  if (!session) return <Navigate to="/signin" replace />;

  if (mustResetPassword) {
    return <ForcePasswordResetCard />;
  }

  if (!school) {
    return (
      <div className="sch-fullpage">
        <div className="sch-card sch-auth sch-center">
          <SchoolIcon size={48} className="sch-accent" />
          <h1>You’re not linked to a school yet</h1>
          <p>Ask your school administrator or teacher for your assigned username and password, or apply to register a new school.</p>
          <button className="sch-btn sch-btn-primary sch-btn-block" onClick={() => refresh()}><RefreshCw size={20} /> Check again</button>
          <Link to="/register" className="sch-btn sch-btn-ghost sch-btn-block">Register a school</Link>
          <button className="sch-link-btn" onClick={() => signOut()}><LogOut size={18} /> Sign out</button>
        </div>
      </div>
    );
  }

  if (school.approval_status && school.approval_status !== 'approved') {
    return <SchoolApplicationStatusCard school={school} />;
  }

  if (!school.onboarding_completed && isSuperAdmin) {
    return <OnboardingWizard school={school} />;
  }

  return <>{children}</>;
}

function OnlyFor({ views, children }: { views: ViewMode[]; children: ReactNode }) {
  const { view } = useSchool();
  return views.includes(view) ? <>{children}</> : <Navigate to="/app" replace />;
}

const STAFF: ViewMode[] = ['leader', 'teacher', 'coach'];
// Teacher's Room is for teachers and coaches only: Super Admins and Admins never see teaching drafts.
const TEACHING: ViewMode[] = ['teacher', 'coach'];

function usePageChrome() {
  useEffect(() => {
    document.title = 'TutorMina Schools';
    const added: HTMLElement[] = [];
    const add = (el: HTMLElement) => { document.head.appendChild(el); added.push(el); };
    const manifest = Object.assign(document.createElement('link'), { rel: 'manifest', href: '/schools-manifest.webmanifest' });
    const theme = Object.assign(document.createElement('meta'), { name: 'theme-color', content: '#2f6f4f' });
    const apple = Object.assign(document.createElement('meta'), { name: 'apple-mobile-web-app-capable', content: 'yes' });
    const touch = Object.assign(document.createElement('link'), { rel: 'apple-touch-icon', href: '/schools-logo.png' });
    [manifest, theme, apple, touch].forEach(add);
    return () => added.forEach(el => el.remove());
  }, []);
}

export default function SchoolsApp({ basename }: { basename: string }) {
  usePageChrome();
  return (
    <AuthProvider>
      <SchoolProvider>
        <ToastProvider>
          <BrowserRouter basename={basename || undefined}>
            <InactivityLogout loginPath="/signin" />
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/signin" element={<SignIn />} />
              <Route path="/register" element={<RegisterSchool />} />
              <Route path="/join" element={<Join />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/terms" element={<PublicShell><Terms product="schools" /></PublicShell>} />
              <Route path="/privacy" element={<PublicShell><Privacy product="schools" /></PublicShell>} />
              <Route path="/contact" element={<PublicShell><NotificationProvider><Contact product="schools" /></NotificationProvider></PublicShell>} />
              <Route path="/app" element={<RequireSchool><SchoolLayout /></RequireSchool>}>
                <Route index element={<Home />} />
                <Route path="profile" element={<SchoolProfile />} />
                <Route path="people" element={<OnlyFor views={['leader']}><People /></OnlyFor>} />
                <Route path="cohorts" element={<OnlyFor views={STAFF}><Cohorts /></OnlyFor>} />
                <Route path="cohorts/:id" element={<OnlyFor views={STAFF}><CohortDetail /></OnlyFor>} />
                <Route path="student-library" element={<OnlyFor views={STAFF}><StudentLibrary /></OnlyFor>} />
                <Route path="learning-zone" element={<SchoolLearningZone />} />
                <Route path="teachers-room" element={<OnlyFor views={TEACHING}><TeachersRoom /></OnlyFor>} />
                <Route path="resources" element={<Resources />} />
                <Route path="inbox" element={<Inbox />} />
                <Route path="inbox/:id" element={<Inbox />} />
                <Route path="live" element={<Live />} />
                <Route path="live/:id" element={<LiveRoom />} />
                <Route path="insights" element={<Insights />} />
                <Route path="courses" element={<OnlyFor views={STAFF}><Courses /></OnlyFor>} />
                <Route path="courses/:id" element={<OnlyFor views={STAFF}><CourseDetail /></OnlyFor>} />
                <Route path="courses/:id/mark/:aid" element={<OnlyFor views={STAFF}><Markbook /></OnlyFor>} />
                <Route path="reports" element={<OnlyFor views={['leader', 'teacher']}><Reports /></OnlyFor>} />
                <Route path="report/:studentId/:periodKey" element={<ReportPrint />} />
                <Route path="children" element={<OnlyFor views={['parent']}><Children /></OnlyFor>} />
                <Route path="children/:id" element={<OnlyFor views={['parent']}><ChildDetail /></OnlyFor>} />
                <Route path="settings" element={<OnlyFor views={['leader']}><Settings /></OnlyFor>} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </SchoolProvider>
    </AuthProvider>
  );
}
