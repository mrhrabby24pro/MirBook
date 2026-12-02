import { ArrowRight, Database, UserCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { PWAInstallButton } from './PWAInstallButton';

export type AppSection = 'workspace' | 'database' | 'account';

interface WorkspaceViewProps {
  onNavigate: (section: AppSection) => void;
}

export function WorkspaceView({ onNavigate }: WorkspaceViewProps) {
  const { profile, user } = useAuth();
  const firstName = (profile?.displayName || user?.displayName || 'there').split(' ')[0];

  return (
    <div className="space-y-8">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-12">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-slate-500 mb-3">
            Empty Starter Workspace · Ready to Extend
          </p>
          <h2
            className="text-xl sm:text-3xl font-bold tracking-tight text-slate-900 mb-3"
            style={{ textWrap: 'balance' }}
          >
            Welcome, {firstName}. Your workspace canvas is intentionally blank.
          </h2>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed mb-8">
            Firebase authentication and Cloud Firestore are connected. Use this view as the clean
            starting point for your own features, or open the database manager to inspect and store
            records right away.
          </p>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('database')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-xl hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
            >
              <Database className="w-4 h-4" />
              <span>Open Database</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('account')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
            >
              <UserCheck className="w-4 h-4" />
              <span>Account & Deployment</span>
            </button>
            <PWAInstallButton variant="compact" />
          </div>
        </div>
      </div>

      <div className="border border-dashed border-slate-300 rounded-2xl min-h-[220px] flex items-center justify-center p-6 text-center">
        <div className="max-w-sm">
          <p className="text-sm font-medium text-slate-700">Future module slot</p>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Replace or extend <span className="font-mono text-slate-700">WorkspaceView</span> as
            you develop your application features.
          </p>
        </div>
      </div>
    </div>
  );
}
