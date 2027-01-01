import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { School as SchoolIcon, RefreshCw, LogOut } from 'lucide-react';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import InactivityLogout from '../components/shared/InactivityLogout';
import { SchoolProvider, useSchool } from './context/SchoolContext';
import { Loading, ToastProvider } from './components/ui';
import SchoolLayout from './components/SchoolLayout';
import { Join, Landing, RegisterSchool, ResetPassword, SignIn } from './pages/Public';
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
import type { ViewMode } from './lib/types';
import './schools.css';

/** Signed in and attached to a school — otherwise explain what to do next. */
function RequireSchool({ children }: { children: ReactNode }) {
  const { session, loading: authLoading, signOut } = useAuth();
  const { school, loading, refresh } = useSchool();
  if (authLoading || (session && loading && !school)) return <div className="sch-fullpage"><Loading label="Opening your school…" /></div>;
  if (!session) return <Navigate to="/signin" replace />;
  if (!school) {
    return (
      <div className="sch-fullpage">
        <div className="sch-card sch-auth sch-center">
          <SchoolIcon size={48} className="sch-accent" />
          <h1>You’re not linked to a school yet</h1>
          <p>If your school has invited you, make sure you signed up with the same email address they used. Otherwise, you can register your school.</p>
          <button className="sch-btn sch-btn-primary sch-btn-block" onClick={() => refresh()}><RefreshCw size={20} /> Check again</button>
          <Link to="/register" className="sch-btn sch-btn-ghost sch-btn-block">Register a school</Link>
          <button className="sch-link-btn" onClick={() => signOut()}><LogOut size={18} /> Sign out</button>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

/** Keeps each role on its own pages, e.g. parents can't open the markbook route directly. */
function OnlyFor({ views, children }: { views: ViewMode[]; children: ReactNode }) {
  const { view } = useSchool();
  return views.includes(view) ? <>{children}</> : <Navigate to="/app" replace />;
}

const STAFF: ViewMode[] = ['leader', 'teacher', 'coach'];

function usePageChrome() {
  useEffect(() => {
    document.title = 'TutorMina Schools';
    const added: HTMLElement[] = [];
    const add = (el: HTMLElement) => { document.head.appendChild(el); added.push(el); };
    const manifest = Object.assign(document.createElement('link'), { rel: 'manifest', href: '/schools-manifest.webmanifest?v=2' });
    const theme = Object.assign(document.createElement('meta'), { name: 'theme-color', content: '#265336' });
    const apple = Object.assign(document.createElement('meta'), { name: 'apple-mobile-web-app-capable', content: 'yes' });
    const touch = Object.assign(document.createElement('link'), { rel: 'apple-touch-icon', href: '/apple-touch-icon.png?v=2' });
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
              <Route path="/app" element={<RequireSchool><SchoolLayout /></RequireSchool>}>
                <Route index element={<Home />} />
                <Route path="people" element={<OnlyFor views={['leader']}><People /></OnlyFor>} />
                <Route path="cohorts" element={<OnlyFor views={STAFF}><Cohorts /></OnlyFor>} />
                <Route path="cohorts/:id" element={<OnlyFor views={STAFF}><CohortDetail /></OnlyFor>} />
                <Route path="courses" element={<OnlyFor views={STAFF}><Courses /></OnlyFor>} />
                <Route path="courses/:id" element={<OnlyFor views={STAFF}><CourseDetail /></OnlyFor>} />
                <Route path="courses/:id/mark/:aid" element={<OnlyFor views={STAFF}><Markbook /></OnlyFor>} />
                <Route path="reports" element={<OnlyFor views={['leader', 'teacher']}><Reports /></OnlyFor>} />
                <Route path="report/:studentId/:periodKey" element={<ReportPrint />} />
                <Route path="children" element={<OnlyFor views={['parent']}><Children /></OnlyFor>} />
                <Route path="children/:id" element={<OnlyFor views={['parent']}><ChildDetail /></OnlyFor>} />
                <Route path="resources" element={<Resources />} />
                <Route path="inbox" element={<Inbox />} />
                <Route path="inbox/:id" element={<Inbox />} />
                <Route path="live" element={<Live />} />
                <Route path="live/:id" element={<LiveRoom />} />
                <Route path="insights" element={<OnlyFor views={STAFF}><Insights /></OnlyFor>} />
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
