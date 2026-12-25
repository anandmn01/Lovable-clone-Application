import { useEffect, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { ProjectsDashboard } from './components/ProjectsDashboard';
import { WorkspaceView } from './components/WorkspaceView';
import { setUnauthorizedHandler } from './lib/api';
import type { AuthResponse, ProjectSummary } from './types/api';

const AUTH_STORAGE_KEY = 'lovable_studio_auth';

function loadStoredAuth(): AuthResponse | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as AuthResponse;
    if (parsed?.token && parsed?.user) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export default function App() {
  const [auth, setAuth] = useState<AuthResponse | null>(loadStoredAuth);
  const [activeProject, setActiveProject] = useState<{
    project: ProjectSummary;
    initialPrompt?: string;
  } | null>(null);

  const handleAuthenticated = (nextAuth: AuthResponse) => {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextAuth));
    setAuth(nextAuth);
  };

  const handleLogout = () => {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    setActiveProject(null);
    setAuth(null);
  };

  useEffect(() => {
    setUnauthorizedHandler(handleLogout);
    return () => setUnauthorizedHandler(null);
  }, []);

  if (!auth) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  if (activeProject) {
    return (
      <WorkspaceView
        token={auth.token}
        project={activeProject.project}
        initialPrompt={activeProject.initialPrompt}
        onBack={() => setActiveProject(null)}
      />
    );
  }

  return (
    <ProjectsDashboard
      token={auth.token}
      user={auth.user}
      onSelectProject={(project, initialPrompt) => setActiveProject({ project, initialPrompt })}
      onLogout={handleLogout}
    />
  );
}
