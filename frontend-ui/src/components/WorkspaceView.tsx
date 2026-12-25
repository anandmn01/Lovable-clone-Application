import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  Loader2,
  RefreshCw,
  Rocket,
  Send,
  Sparkles,
  Square,
  Terminal,
  User,
  Users,
  Wrench,
} from 'lucide-react';
import { chatApi, filesApi, projectsApi } from '../lib/api';
import { buildFileTree, parseLiveStream } from '../lib/streamParser';
import { buildSandboxPreviewHtml } from '../lib/previewBuilder';
import type { ChatEventResponse, ChatResponse, FileNode, ProjectSummary } from '../types/api';
import { FileTreePane } from './FileTreePane';
import { MembersModal } from './MembersModal';

interface WorkspaceViewProps {
  token: string;
  project: ProjectSummary;
  initialPrompt?: string;
  onBack: () => void;
}

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  token,
  project,
  initialPrompt,
  onBack,
}) => {
  const [messages, setMessages] = useState<ChatResponse[]>([]);
  const [files, setFiles] = useState<FileNode[]>([]);
  const [treeLoaded, setTreeLoaded] = useState(false);
  const [fileContents, setFileContents] = useState<Record<string, string>>({});
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [pendingUserPrompt, setPendingUserPrompt] = useState<string | null>(null);
  const [streamingRawText, setStreamingRawText] = useState('');
  const [syncingKafka, setSyncingKafka] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'code' | 'preview'>('code');
  const [copied, setCopied] = useState(false);
  const [showMembers, setShowMembers] = useState(false);

  const [deploying, setDeploying] = useState(false);
  const [deployUrl, setDeployUrl] = useState<string | null>(null);
  const [deployError, setDeployError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const initialTriggeredRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const fileTreeNodes = useMemo(() => buildFileTree(files), [files]);
  const liveSegments = useMemo(() => parseLiveStream(streamingRawText), [streamingRawText]);
  const canEdit = project.role === 'OWNER' || project.role === 'EDITOR';

  const loadFileContent = async (path: string, force = false) => {
    setSelectedPath(path);
    if (!force && typeof fileContents[path] === 'string') {
      return;
    }
    setLoadingFile(true);
    try {
      const text = await filesApi.getContent(token, project.id, path);
      setFileContents((prev) => ({ ...prev, [path]: text }));
    } catch (err) {
      setFileContents((prev) => ({
        ...prev,
        [path]: `// Failed to fetch ${path}: ${err instanceof Error ? err.message : 'Unknown error'}`,
      }));
    } finally {
      setLoadingFile(false);
    }
  };

  const refreshWorkspaceState = async (preloadAll = false) => {
    const [history, tree] = await Promise.all([
      chatApi.getHistory(token, project.id).catch(() => []),
      filesApi.getTree(token, project.id).catch(() => ({ files: [] })),
    ]);
    setMessages(history);
    setFiles(tree.files);
    setTreeLoaded(true);

    if (tree.files.length > 0) {
      const preferred =
        tree.files.find((f) => f.path === selectedPath)?.path ??
        tree.files.find((f) => f.path === 'src/App.tsx')?.path ??
        tree.files[0].path;
      await loadFileContent(preferred, preloadAll);

      if (preloadAll) {
        const rest = tree.files.map((f) => f.path).filter((p) => p !== preferred);
        const fetched = await Promise.all(
          rest.map(async (p) => [p, await filesApi.getContent(token, project.id, p).catch(() => '')] as const),
        );
        setFileContents((prev) => {
          const next = { ...prev };
          for (const [p, content] of fetched) {
            next[p] = content;
          }
          return next;
        });
      }
    }
  };

  useEffect(() => {
    setTreeLoaded(false);
    void refreshWorkspaceState(false);
  }, [project.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingRawText, pendingUserPrompt]);

  useEffect(() => {
    if (activeTab !== 'preview' || files.length === 0) {
      return;
    }
    const missing = files.map((f) => f.path).filter((p) => typeof fileContents[p] !== 'string');
    if (missing.length === 0) {
      return;
    }
    void Promise.all(
      missing.map(async (p) => [p, await filesApi.getContent(token, project.id, p).catch(() => '')] as const),
    ).then((loaded) => {
      setFileContents((prev) => {
        const next = { ...prev };
        for (const [p, content] of loaded) {
          next[p] = content;
        }
        return next;
      });
    });
  }, [activeTab, files]);

  const sendPrompt = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || streaming) {
      return;
    }

    setChatError(null);
    setPrompt('');
    setPendingUserPrompt(trimmed);
    setStreamingRawText('');
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await chatApi.stream(
        token,
        project.id,
        trimmed,
        (chunk) => {
          setStreamingRawText((prev) => prev + chunk);
        },
        controller.signal,
      );

      // Give Kafka -> workspace-service -> MinIO a brief moment to persist async file events
      setSyncingKafka(true);
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1800));
        await refreshWorkspaceState(attempt === 2);
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setChatError(err instanceof Error ? err.message : 'Streaming request failed');
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setSyncingKafka(false);
      setPendingUserPrompt(null);
      setStreamingRawText('');
      void refreshWorkspaceState(false);
    }
  };

  useEffect(() => {
    if (!treeLoaded || !initialPrompt || initialTriggeredRef.current) {
      return;
    }
    initialTriggeredRef.current = true;

    if (files.length === 0) {
      void sendPrompt(
        `The project is brand new and empty. Do not call read_files; directly output <message phase="planning">, complete <file path="..."> tags including package.json (with vite ^6.0.11, @tailwindcss/vite ^4.0.0, tailwindcss ^4.0.0, daisyui ^5.0.0), vite.config.ts (with react(), tailwindcss(), and server: { allowedHosts: true }), index.html, src/index.css, src/main.tsx, and src/App.tsx for: ${initialPrompt}, and <message phase="completed">.`,
      );
      return;
    }

    void sendPrompt(
      `A Vite 6 + React 18 + TypeScript + Tailwind CSS 4 (@tailwindcss/vite) + daisyUI v5 starter template already exists in FILE_TREE (including vite.config.ts with allowedHosts: true). Read package.json if needed (keep @tailwindcss/vite, daisyui, and vite.config.ts intact), then build: ${initialPrompt}`,
    );
  }, [treeLoaded, initialPrompt, files.length]);

  const handleStopStream = () => {
    abortRef.current?.abort();
  };

  const handleCopyCode = async () => {
    if (!selectedPath || typeof fileContents[selectedPath] !== 'string') {
      return;
    }
    await navigator.clipboard.writeText(fileContents[selectedPath]);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadFile = () => {
    if (!selectedPath || typeof fileContents[selectedPath] !== 'string') {
      return;
    }
    const blob = new Blob([fileContents[selectedPath]], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedPath.split('/').pop() ?? 'file.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeploy = async () => {
    setDeploying(true);
    setDeployError(null);
    try {
      const res = await projectsApi.deploy(token, project.id);
      setDeployUrl(res.previewUrl);
    } catch (err) {
      setDeployError(
        err instanceof Error
          ? `${err.message} (Backend cluster preview requires Kubernetes Stage 3; use the Sandbox Preview tab for Docker local mode.)`
          : 'Deploy failed',
      );
    } finally {
      setDeploying(false);
    }
  };

  const previewReady = useMemo(
    () => files.length > 0 && files.every((f) => typeof fileContents[f.path] === 'string'),
    [files, fileContents],
  );
  const previewHtml = useMemo(
    () => (previewReady ? buildSandboxPreviewHtml(fileContents) : null),
    [previewReady, fileContents],
  );

  const renderPersistedEvent = (event: ChatEventResponse) => {
    if (event.type === 'THOUGHT') {
      return (
        <div
          key={event.id}
          className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 bg-zinc-900 border border-zinc-800 px-2.5 py-1 rounded-full"
        >
          <Sparkles className="w-3 h-3 text-amber-400" />
          <span>{event.content}</span>
        </div>
      );
    }

    if (event.type === 'TOOL_LOG') {
      return (
        <div
          key={event.id}
          className="flex items-center gap-2 text-xs text-cyan-300 bg-cyan-500/10 border border-cyan-500/20 px-3 py-2 rounded-xl"
        >
          <Wrench className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{event.content}</span>
          {event.metadata && (
            <span className="ml-auto font-mono text-[10px] text-cyan-400/80">{event.metadata}</span>
          )}
        </div>
      );
    }

    if (event.type === 'FILE_EDIT' && event.filePath) {
      return (
        <button
          key={event.id}
          type="button"
          onClick={() => {
            setActiveTab('code');
            void loadFileContent(event.filePath!);
          }}
          className="w-full flex items-center justify-between gap-2 text-xs text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/25 px-3 py-2 rounded-xl transition cursor-pointer"
        >
          <span className="flex items-center gap-2 min-w-0">
            <FileCode2 className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono truncate">{event.filePath}</span>
          </span>
          <span className="text-[10px] text-emerald-400 shrink-0">View File</span>
        </button>
      );
    }

    return (
      <div key={event.id} className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
        {event.content}
      </div>
    );
  };

  return (
    <div className="h-screen bg-zinc-950 text-zinc-100 flex flex-col overflow-hidden">
      {/* Top Studio Navbar */}
      <header className="h-14 shrink-0 border-b border-zinc-800 bg-zinc-950 px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 transition cursor-pointer"
            title="Back to Projects"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-semibold text-sm text-white truncate">{project.name}</h1>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700/70">
                {project.role}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">Project #{project.id} • {files.length} files</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="bg-zinc-900 border border-zinc-800 p-0.5 rounded-lg flex items-center">
            <button
              type="button"
              onClick={() => setActiveTab('code')}
              className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === 'code' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Code</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === 'preview' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowMembers(true)}
            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-300 flex items-center gap-1.5 transition cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden sm:inline">Members</span>
          </button>

          <button
            type="button"
            disabled={deploying}
            onClick={() => void handleDeploy()}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5 transition cursor-pointer"
          >
            {deploying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Rocket className="w-3.5 h-3.5" />}
            <span>Deploy</span>
          </button>
        </div>
      </header>

      {(deployUrl || deployError) && (
        <div
          className={`px-4 py-2 text-xs flex items-center justify-between border-b ${
            deployUrl
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
          }`}
        >
          <span>
            {deployUrl ? (
              <>
                Live K8s Preview:{' '}
                <a href={deployUrl} target="_blank" rel="noreferrer" className="underline font-medium">
                  {deployUrl}
                </a>
              </>
            ) : (
              deployError
            )}
          </span>
          <button
            type="button"
            onClick={() => {
              setDeployUrl(null);
              setDeployError(null);
            }}
            className="underline opacity-80 hover:opacity-100 ml-3"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Workbench */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left: AI Chat Panel */}
        <section className="w-full lg:w-[400px] xl:w-[440px] shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-800 flex flex-col min-h-0 bg-zinc-950">
          <div className="px-4 py-2.5 border-b border-zinc-800/80 flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-300 flex items-center gap-1.5">
              <Bot className="w-3.5 h-3.5 text-indigo-400" />
              AI Builder Stream
            </span>
            <button
              type="button"
              onClick={() => void refreshWorkspaceState(false)}
              className="text-zinc-500 hover:text-zinc-200 flex items-center gap-1 cursor-pointer"
              title="Refresh chat and files"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Sync</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && !pendingUserPrompt && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
                <p className="text-xs font-medium text-zinc-200">
                  Ready to build <span className="text-indigo-400">{project.name}</span>
                </p>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {files.length === 0
                    ? 'This project currently has 0 files. Tell the AI to create package.json, index.html, src/main.tsx, and src/App.tsx directly, or click a starter below:'
                    : 'Ask the AI to add features, refactor components, or redesign your UI.'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={!canEdit || streaming}
                    onClick={() =>
                      void sendPrompt(
                        files.length === 0
                          ? 'The project is brand new and empty. Do not call read_files; directly output <message phase="planning">, complete <file path="..."> tags for package.json, index.html, src/main.tsx, and src/App.tsx for a sleek React counter app with keyboard shortcuts, and <message phase="completed">.'
                          : 'Add a clean dark/light theme switcher and keyboard shortcut guide.',
                      )
                    }
                    className="text-[11px] px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition cursor-pointer"
                  >
                    {files.length === 0 ? 'Build React Counter App' : 'Add Theme Switcher'}
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit || streaming}
                    onClick={() =>
                      void sendPrompt(
                        files.length === 0
                          ? 'The project is brand new and empty. Do not call read_files; directly output <message phase="planning">, complete <file path="..."> tags for package.json, index.html, src/main.tsx, and src/App.tsx for a modern Kanban task board in React, and <message phase="completed">.'
                          : 'Add search and filter controls.',
                      )
                    }
                    className="text-[11px] px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition cursor-pointer"
                  >
                    {files.length === 0 ? 'Build Kanban Board' : 'Add Search Filter'}
                  </button>
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div key={msg.id} className="space-y-2">
                {msg.role === 'USER' ? (
                  <div className="flex items-start gap-2.5 justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-600/20 border border-indigo-500/30 px-3.5 py-2.5 text-sm text-indigo-100 whitespace-pre-wrap">
                      {msg.content}
                    </div>
                    <div className="w-6 h-6 rounded-full bg-zinc-800 flex items-center justify-center shrink-0 mt-0.5">
                      <User className="w-3.5 h-3.5 text-zinc-300" />
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5">
                    <div className="w-6 h-6 rounded-full bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="w-3.5 h-3.5 text-indigo-400" />
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      {msg.events && msg.events.length > 0 ? (
                        msg.events.map(renderPersistedEvent)
                      ) : (
                        <div className="text-sm text-zinc-200 whitespace-pre-wrap">{msg.content}</div>
                      )}
                      {msg.tokensUsed != null && (
                        <p className="text-[10px] text-zinc-500 font-mono">
                          {msg.tokensUsed.toLocaleString()} output tokens
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}

            {pendingUserPrompt && (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-600/20 border border-indigo-500/30 px-3.5 py-2.5 text-sm text-indigo-100 whitespace-pre-wrap">
                    {pendingUserPrompt}
                  </div>
                  <div className="w-6 h-6 rounded-full bg-zinc-800 flex items-center justify-center shrink-0 mt-0.5">
                    <User className="w-3.5 h-3.5 text-zinc-300" />
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <div className="w-6 h-6 rounded-full bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center shrink-0 mt-0.5">
                    <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-2">
                    {liveSegments.length === 0 ? (
                      <div className="text-xs text-zinc-400 flex items-center gap-2 py-1">
                        <span>Waiting for Gemini response stream...</span>
                      </div>
                    ) : (
                      liveSegments.map((seg) => {
                        if (seg.kind === 'file') {
                          const lineCount = seg.content.split('\n').length;
                          return (
                            <div
                              key={seg.id}
                              className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-200"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                {seg.complete ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                ) : (
                                  <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
                                )}
                                <span className="font-mono truncate">{seg.label}</span>
                              </span>
                              <span className="text-[10px] font-mono text-emerald-400/80 shrink-0">
                                {lineCount} lines
                              </span>
                            </div>
                          );
                        }
                        if (seg.kind === 'tool') {
                          return (
                            <div
                              key={seg.id}
                              className="flex items-center gap-2 text-xs px-3 py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-cyan-200"
                            >
                              <Wrench className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{seg.content || seg.label}</span>
                            </div>
                          );
                        }
                        return (
                          <div key={seg.id} className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
                            {seg.content}
                          </div>
                        );
                      })
                    )}

                    {syncingKafka && (
                      <div className="text-xs text-indigo-300 flex items-center gap-2 pt-1">
                        <Terminal className="w-3.5 h-3.5" />
                        <span>Syncing generated files via Kafka & MinIO...</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {chatError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-300">
                {chatError}
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Prompt Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendPrompt(prompt);
            }}
            className="p-3 border-t border-zinc-800 bg-zinc-950"
          >
            <div className="rounded-xl bg-zinc-900 border border-zinc-800 focus-within:border-indigo-500 p-2 flex items-end gap-2 transition">
              <textarea
                rows={2}
                disabled={!canEdit || streaming}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendPrompt(prompt);
                  }
                }}
                placeholder={
                  canEdit
                    ? 'Ask Gemini to build or update features... (Enter to send)'
                    : 'Viewer role: read-only access'
                }
                className="flex-1 bg-transparent resize-none text-xs text-zinc-100 placeholder-zinc-500 px-1.5 py-1 focus:outline-none"
              />

              {streaming ? (
                <button
                  type="button"
                  onClick={handleStopStream}
                  className="p-2 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/30 transition cursor-pointer"
                  title="Stop streaming"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!canEdit || !prompt.trim()}
                  className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white transition cursor-pointer"
                  title="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Right: Files + Code / Preview Workbench */}
        <section className="flex-1 flex min-h-0 min-w-0 bg-zinc-950">
          {activeTab === 'code' ? (
            <div className="flex-1 flex min-h-0 min-w-0">
              {/* File Tree Sidebar */}
              <aside className="w-56 sm:w-64 shrink-0 border-r border-zinc-800 bg-zinc-900/30 flex flex-col min-h-0">
                <div className="px-3 py-2.5 border-b border-zinc-800/80 flex items-center justify-between text-xs text-zinc-400">
                  <span className="font-medium uppercase tracking-wider text-[10px]">Explorer</span>
                  <span className="text-[10px] font-mono">{files.length}</span>
                </div>
                <div className="flex-1 overflow-y-auto">
                  <FileTreePane
                    nodes={fileTreeNodes}
                    selectedPath={selectedPath}
                    onSelectFile={(path) => void loadFileContent(path)}
                  />
                </div>
              </aside>

              {/* Code Viewer */}
              <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-[#0c0d10]">
                <div className="h-10 shrink-0 border-b border-zinc-800/80 px-4 flex items-center justify-between bg-zinc-900/50">
                  <span className="font-mono text-xs text-zinc-300 truncate">
                    {selectedPath ?? 'Select a file to inspect'}
                  </span>

                  {selectedPath && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyCode()}
                        className="px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 flex items-center gap-1 cursor-pointer"
                      >
                        {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copied ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadFile}
                        className="px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-6">
                  {loadingFile ? (
                    <div className="h-full flex items-center justify-center text-zinc-500 gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Fetching from MinIO...</span>
                    </div>
                  ) : selectedPath && typeof fileContents[selectedPath] === 'string' ? (
                    <table className="w-full border-collapse">
                      <tbody>
                        {fileContents[selectedPath].split('\n').map((line, idx) => (
                          <tr key={idx} className="hover:bg-zinc-900/60">
                            <td className="select-none pr-4 text-right text-zinc-600 w-10 align-top">
                              {idx + 1}
                            </td>
                            <td className="text-zinc-200 whitespace-pre">{line}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-zinc-600 gap-2">
                      <FileCode2 className="w-8 h-8" />
                      <span className="font-sans text-xs">
                        {files.length === 0
                          ? 'No files in this workspace yet.'
                          : 'Pick a file on the left to inspect its contents.'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-0 bg-zinc-900">
              <div className="h-10 shrink-0 border-b border-zinc-800 px-4 flex items-center justify-between bg-zinc-950 text-xs">
                <span className="text-zinc-300 font-medium">
                  In-Browser Sandbox Preview (local Docker helper)
                </span>
                <span className="text-[11px] text-zinc-500">
                  Compiled from MinIO workspace files
                </span>
              </div>
              {files.length > 0 && !previewReady ? (
                <div className="flex-1 flex flex-col items-center justify-center text-zinc-400 gap-2 p-6 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                  <p className="text-xs">Loading workspace files from MinIO for preview...</p>
                </div>
              ) : previewHtml ? (
                <iframe
                  title="App Sandbox Preview"
                  sandbox="allow-scripts allow-same-origin"
                  srcDoc={previewHtml}
                  className="flex-1 w-full bg-zinc-950 border-0"
                />
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-zinc-500 gap-2 p-6 text-center">
                  <Eye className="w-8 h-8 text-zinc-600" />
                  <p className="text-sm text-zinc-300">No previewable React entry found yet</p>
                  <p className="text-xs text-zinc-500 max-w-md">
                    Generate an app containing <code className="text-zinc-300">src/App.tsx</code> or{' '}
                    <code className="text-zinc-300">index.html</code> to render a live preview here.
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {showMembers && (
        <MembersModal
          token={token}
          projectId={project.id}
          currentUserRole={project.role}
          onClose={() => setShowMembers(false)}
        />
      )}
    </div>
  );
};
