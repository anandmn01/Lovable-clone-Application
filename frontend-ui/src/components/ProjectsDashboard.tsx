import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Plus,
  FolderGit2,
  Trash2,
  Pencil,
  Check,
  X,
  LogOut,
  CreditCard,
  Loader2,
  ArrowRight,
  Clock,
  ExternalLink,
} from 'lucide-react';
import { billingApi, projectsApi } from '../lib/api';
import type { ProjectSummary, SubscriptionResponse, UserProfile } from '../types/api';

interface ProjectsDashboardProps {
  token: string;
  user: UserProfile;
  onSelectProject: (project: ProjectSummary, initialPrompt?: string) => void;
  onLogout: () => void;
}

export const ProjectsDashboard: React.FC<ProjectsDashboardProps> = ({
  token,
  user,
  onSelectProject,
  onLogout,
}) => {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [promptInput, setPromptInput] = useState('');
  const [newProjectName, setNewProjectName] = useState('');
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');

  const [showBillingModal, setShowBillingModal] = useState(false);
  const [billingBusy, setBillingBusy] = useState(false);
  const [billingMessage, setBillingMessage] = useState<string | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const [projectList, sub] = await Promise.all([
        projectsApi.list(token),
        billingApi.getSubscription(token).catch(() => null),
      ]);
      setProjects(projectList);
      setSubscription(sub);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workspace projects');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, [token]);

  const handleQuickPromptCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = promptInput.trim();
    if (!prompt || creating) {
      return;
    }

    const derivedName = prompt
      .replace(/[^a-zA-Z0-9\s-]/g, '')
      .trim()
      .split(/\s+/)
      .slice(0, 3)
      .join('-')
      .toLowerCase();

    setCreating(true);
    setError(null);
    try {
      const created = await projectsApi.create(token, derivedName || 'new-app');
      const summary: ProjectSummary = { ...created, role: 'OWNER' };
      setPromptInput('');
      onSelectProject(summary, prompt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
      setCreating(false);
    }
  };

  const handleCreateNamedProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newProjectName.trim();
    if (!name || creating) {
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const created = await projectsApi.create(token, name);
      const summary: ProjectSummary = { ...created, role: 'OWNER' };
      setProjects((prev) => [summary, ...prev]);
      setNewProjectName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  const handleRename = async (projectId: number) => {
    const trimmed = editingName.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    try {
      const updated = await projectsApi.rename(token, projectId, trimmed);
      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? { ...p, name: updated.name, updatedAt: updated.updatedAt } : p)),
      );
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleDelete = async (projectId: number) => {
    try {
      await projectsApi.remove(token, projectId);
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleBillingCheckout = async (planId: number) => {
    setBillingBusy(true);
    setBillingMessage(null);
    try {
      const res = await billingApi.createCheckout(token, planId);
      window.open(res.checkoutUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setBillingMessage(err instanceof Error ? err.message : 'Checkout unavailable');
    } finally {
      setBillingBusy(false);
    }
  };

  const handleBillingPortal = async () => {
    setBillingBusy(true);
    setBillingMessage(null);
    try {
      const res = await billingApi.openPortal(token);
      window.open(res.portalUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setBillingMessage(err instanceof Error ? err.message : 'Customer portal unavailable');
    } finally {
      setBillingBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 flex items-center justify-center shadow-md shadow-indigo-500/20">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <span className="font-semibold text-sm tracking-tight text-white">Lovable Studio</span>
              <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                {subscription?.plan?.name ?? 'Free'} Plan
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setBillingMessage(null);
                setShowBillingModal(true);
              }}
              className="text-xs px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 flex items-center gap-1.5 transition cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5 text-indigo-400" />
              <span>Plan & Usage</span>
            </button>

            <div className="hidden sm:flex items-center gap-2 text-xs text-zinc-400 px-2.5 py-1 rounded-lg bg-zinc-900/70 border border-zinc-800/70">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span>{user.name || user.username}</span>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="text-xs px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 flex items-center gap-1.5 transition cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 space-y-10">
        {/* Hero AI Prompt Box */}
        <section className="rounded-3xl bg-gradient-to-b from-zinc-900/90 to-zinc-900/40 border border-zinc-800 p-6 sm:p-10 shadow-2xl relative overflow-hidden">
          <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-[220px] bg-indigo-500/15 blur-3xl rounded-full" />
          <div className="relative max-w-3xl mx-auto text-center space-y-4">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              What do you want to build today?
            </h2>
            <p className="text-sm text-zinc-400">
              Describe an app to generate React code with Gemini, stream live file edits, and sync via Kafka to MinIO.
            </p>

            <form onSubmit={handleQuickPromptCreate} className="mt-6">
              <div className="bg-zinc-950/90 border border-zinc-800 focus-within:border-indigo-500 rounded-2xl p-2 flex flex-col sm:flex-row gap-2 shadow-xl transition">
                <input
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  placeholder="e.g., Create a sleek Pomodoro timer app with stats in React"
                  className="flex-1 bg-transparent px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={creating || !promptInput.trim()}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>Generate App</span>
                </button>
              </div>
            </form>
          </div>
        </section>

        {error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-300 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="text-red-400 hover:text-red-200">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Projects List */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-white">Your Projects</h3>
              <p className="text-xs text-zinc-400">Open an existing workspace or create an empty project.</p>
            </div>

            <form onSubmit={handleCreateNamedProject} className="flex items-center gap-2">
              <input
                type="text"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                placeholder="New project name..."
                className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                disabled={creating || !newProjectName.trim()}
                className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create</span>
              </button>
            </form>
          </div>

          {loading ? (
            <div className="py-16 flex items-center justify-center text-zinc-500 gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading projects...</span>
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/20 py-14 text-center space-y-2">
              <FolderGit2 className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="text-sm text-zinc-300 font-medium">No projects yet</p>
              <p className="text-xs text-zinc-500">Use the prompt box above or create a project to get started.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects.map((project) => (
                <div
                  key={project.id}
                  className="group rounded-2xl bg-zinc-900/60 border border-zinc-800/90 hover:border-zinc-700 p-5 flex flex-col justify-between transition shadow-sm"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      {editingId === project.id ? (
                        <div className="flex items-center gap-1.5 flex-1">
                          <input
                            type="text"
                            autoFocus
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleRename(project.id);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            className="flex-1 bg-zinc-950 border border-indigo-500 rounded-lg px-2.5 py-1 text-sm text-white focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void handleRename(project.id)}
                            className="p-1 text-emerald-400 hover:bg-zinc-800 rounded"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="p-1 text-zinc-400 hover:bg-zinc-800 rounded"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectProject(project)}
                          className="text-left font-semibold text-base text-white group-hover:text-indigo-400 transition truncate cursor-pointer"
                        >
                          {project.name}
                        </button>
                      )}

                      <span className="shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300 border border-zinc-700/60">
                        {project.role}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                      <Clock className="w-3 h-3" />
                      <span>Updated {new Date(project.updatedAt).toLocaleString()}</span>
                    </div>
                  </div>

                  <div className="mt-5 pt-3 border-t border-zinc-800/70 flex items-center justify-between">
                    <div className="flex items-center gap-1">
                      {project.role !== 'VIEWER' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(project.id);
                              setEditingName(project.name);
                            }}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition cursor-pointer"
                            title="Rename project"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(project.id)}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800 transition cursor-pointer"
                            title="Delete project"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectProject(project)}
                      className="text-xs font-medium text-indigo-400 hover:text-indigo-300 flex items-center gap-1 transition cursor-pointer"
                    >
                      <span>Open Studio</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Billing / Plan Modal */}
      {showBillingModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-indigo-400" />
                Subscription & Usage
              </h3>
              <button
                type="button"
                onClick={() => setShowBillingModal(false)}
                className="p-1 text-zinc-400 hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-4 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-400">Current Plan</span>
                <span className="font-semibold text-white">{subscription?.plan?.name ?? 'Free'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Status</span>
                <span className="text-emerald-400">{subscription?.status ?? 'ACTIVE (Fallback)'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Max Projects</span>
                <span className="text-zinc-200">{subscription?.plan?.maxProjects ?? 100}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Daily Token Allowance</span>
                <span className="text-zinc-200">
                  {subscription?.plan?.unlimitedAi
                    ? 'Unlimited'
                    : (subscription?.plan?.maxTokensPerDay ?? 100000).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Tokens Used This Cycle</span>
                <span className="text-zinc-200">
                  {(subscription?.tokensUsedThisCycle ?? 0).toLocaleString()}
                </span>
              </div>
            </div>

            {billingMessage && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200">
                {billingMessage}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={billingBusy}
                onClick={() => void handleBillingCheckout(1)}
                className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-medium text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Upgrade (Plan #1)</span>
              </button>
              <button
                type="button"
                disabled={billingBusy}
                onClick={() => void handleBillingPortal()}
                className="flex-1 py-2 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Billing Portal</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
