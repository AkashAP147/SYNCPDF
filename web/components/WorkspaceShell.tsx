'use client';

import React, { useEffect, useState } from 'react';
import {
  FileText,
  PanelLeft,
  Sun,
  Moon,
  LogOut,
  Wifi,
  WifiOff,
  Bookmark as BookmarkIcon,
  Highlighter,
  Plus,
  Trash2,
  Cloud,
  RefreshCw,
  Folder,
  ChevronDown,
  Download,
  Pencil,
  GripVertical,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import { useWorkspace } from '@/hooks/useWorkspace';
import { AuthScreen } from './AuthScreen';
import { TabBar } from './TabBar';
import { DashboardView } from './DashboardView';
import { PdfReader } from './PdfReader';
import { DrivePickerModal } from './DrivePickerModal';
import { UploadToDriveModal } from './UploadToDriveModal';
import { PwaInstallBanner, usePwaInstall } from './PwaInstallBanner';
import { SyncPdfLogo } from './SyncPdfLogo';
import { precacheWorkspacePdfs } from '@/lib/pdfCache';
import { uploadPdfToDrive } from '@/services/driveClient';
import {
  addAnnotation,
  addBookmark,
  addDocumentToWorkspace,
  closeTab,
  deleteAnnotation,
  deleteBookmark,
  openDocumentTab,
  removeDocumentFromWorkspace,
  reorderDocuments,
  reorderTabs,
  saveReadingProgress,
  updateWorkspaceSettings,
} from '@/services/syncService';
import { DriveFileItem, ThemeMode, WorkspaceDocument } from '@/types/workspace';

export function WorkspaceShell() {
  const {
    configured,
    user,
    authLoading,
    liveFollow,
    toggleLiveFollow,
    markLocalAction,
    openTabOptimistic,
    activeWorkspaceId,
    workspacesList,
    workspace,
    workspaceLoading,
    orderedTabs,
    documentsList,
    isOnline,
    driveConnected,
    driveEmail,
    authError,
    switchWorkspace,
    createWorkspace,
    renameWorkspace,
    deleteWorkspace,
    signInWithEmail,
    signUpWithEmail,
    resetPassword,
    signInWithGoogle,
    reconnectDrive,
    logout,
  } = useWorkspace();

  const [viewMode, setViewMode] = useState<'dashboard' | 'reader'>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [sidebarTab, setSidebarTab] = useState<'docs' | 'bookmarks' | 'notes'>('docs');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadTask, setUploadTask] = useState<{
    status: 'uploading' | 'done' | 'error';
    completedCount: number;
    totalCount: number;
    currentName: string;
    targetWorkspaceId: string;
    uploadedDocs: WorkspaceDocument[];
    error?: string;
    authRequired?: boolean;
  } | null>(null);
  const [draggedDocId, setDraggedDocId] = useState<string | null>(null);
  const [dragOverDocId, setDragOverDocId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [driveMenuOpen, setDriveMenuOpen] = useState(false);
  const { canInstall, promptInstall } = usePwaInstall();

  // Automatically download & cache all workspace PDFs in the background while online
  useEffect(() => {
    if (!user || !isOnline || documentsList.length === 0) return;
    void precacheWorkspacePdfs(user, documentsList);
  }, [user, isOnline, documentsList]);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window === 'undefined') return 'system';
    const saved = window.localStorage.getItem('syncpdf_theme') as ThemeMode | null;
    return saved || 'system';
  });

  useEffect(() => {
    const root = window.document.documentElement;
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
    root.classList.toggle('dark', isDark);
  }, [theme]);

  // Automatically switch to reader if workspace restores with an active tab
  useEffect(() => {
    if (!workspaceLoading) {
      if (workspace.activeDocumentId && orderedTabs.length > 0) {
        setViewMode('reader');
      } else {
        setViewMode('dashboard');
      }
    }
  }, [workspaceLoading, activeWorkspaceId]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center text-sm text-zinc-500">
        Loading SYNCPDF...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        configured={configured}
        authError={authError}
        onSignInGoogle={signInWithGoogle}
        onSignInEmail={signInWithEmail}
        onSignUpEmail={signUpWithEmail}
        onResetPassword={resetPassword}
      />
    );
  }

  const activeDoc = workspace.activeDocumentId
    ? workspace.documents[workspace.activeDocumentId]
    : null;

  const activeBookmarks = activeDoc
    ? Object.values(workspace.bookmarks)
        .filter((b) => b.documentId === activeDoc.id)
        .sort((a, b) => a.page - b.page)
    : [];

  const activeAnnotations = activeDoc
    ? Object.values(workspace.annotations)
        .filter((a) => a.documentId === activeDoc.id)
        .sort((a, b) => a.page - b.page)
    : [];

  const handleOpenDocument = (documentId: string) => {
    openTabOptimistic(documentId);
    setViewMode('reader');
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const handleAddDriveDocuments = async (files: DriveFileItem[]) => {
    markLocalAction();
    const accountId = user.providerData[0]?.uid || user.uid;
    for (const f of files) {
      await addDocumentToWorkspace(
        user.uid,
        activeWorkspaceId,
        f,
        accountId,
        workspace.documents
      );
    }
  };

  const handleStartBackgroundUpload = (
    filesToUpload: File[],
    targetWorkspaceId: string,
    parentFolderId: string
  ) => {
    if (filesToUpload.length === 0) return;
    const accountId = user.providerData[0]?.uid || user.uid;
    setUploadTask({
      status: 'uploading',
      completedCount: 0,
      totalCount: filesToUpload.length,
      currentName: filesToUpload[0].name,
      targetWorkspaceId,
      uploadedDocs: [],
    });

    void (async () => {
      const uploadedDocs: WorkspaceDocument[] = [];
      try {
        for (let i = 0; i < filesToUpload.length; i += 1) {
          const f = filesToUpload[i];
          setUploadTask({
            status: 'uploading',
            completedCount: i,
            totalCount: filesToUpload.length,
            currentName: f.name,
            targetWorkspaceId,
            uploadedDocs: [...uploadedDocs],
          });
          const item = await uploadPdfToDrive(user, f, parentFolderId);
          markLocalAction();
          const addedDoc = await addDocumentToWorkspace(
            user.uid,
            targetWorkspaceId,
            item,
            accountId,
            targetWorkspaceId === activeWorkspaceId ? workspace.documents : {}
          );
          uploadedDocs.push(addedDoc);
        }
        setUploadTask({
          status: 'done',
          completedCount: filesToUpload.length,
          totalCount: filesToUpload.length,
          currentName:
            filesToUpload.length === 1
              ? filesToUpload[0].name
              : `${filesToUpload.length} PDFs`,
          targetWorkspaceId,
          uploadedDocs,
        });
      } catch (err) {
        const code = (err as Error & { code?: string }).code;
        setUploadTask({
          status: 'error',
          completedCount: uploadedDocs.length,
          totalCount: filesToUpload.length,
          currentName: filesToUpload[uploadedDocs.length]?.name || '',
          targetWorkspaceId,
          uploadedDocs,
          error: err instanceof Error ? err.message : 'Upload failed.',
          authRequired: code === 'DRIVE_AUTH_REQUIRED',
        });
      }
    })();
  };

  const handleFilesSelectedForUpload = (files: FileList | File[]) => {
    const pdfs = Array.from(files).filter(
      (f) =>
        f.type === 'application/pdf' ||
        f.name.toLowerCase().endsWith('.pdf')
    );
    if (pdfs.length === 0) return;
    setUploadFiles(pdfs);
    setUploadModalOpen(true);
  };

  const toggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('syncpdf_theme', next);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setDragActive(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (e.dataTransfer.files?.length) {
          handleFilesSelectedForUpload(e.dataTransfer.files);
        }
      }}
      className="h-dvh w-full flex flex-col bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 overflow-hidden relative"
    >
      {dragActive && (
        <div className="fixed inset-0 z-50 bg-indigo-600/20 backdrop-blur-xs border-4 border-dashed border-indigo-500 flex items-center justify-center pointer-events-none">
          <div className="bg-white dark:bg-zinc-900 px-6 py-4 rounded-2xl shadow-2xl text-sm font-semibold">
            Drop PDF to upload to Google Drive
          </div>
        </div>
      )}
      <PwaInstallBanner />
      {/* Top Application Bar */}
      <header className="h-12 px-2.5 sm:px-4 bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            title="Toggle sidebar"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-2">
            <SyncPdfLogo className="h-7 w-7 rounded-lg" />
            <span className="font-semibold text-sm tracking-tight hidden sm:inline">SYNCPDF</span>
          </div>

          {/* Workspace Folder Switcher */}
          <div className="relative group">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium transition cursor-pointer max-w-[160px]"
            >
              <Folder className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
              <span className="truncate">{workspace.name || 'My Workspace'}</span>
              <ChevronDown className="h-3 w-3 opacity-60 shrink-0" />
            </button>
            <div className="hidden group-hover:block absolute left-0 top-full pt-1.5 z-50 w-56">
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-lg p-1.5 text-xs space-y-0.5">
                {workspacesList.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => switchWorkspace(ws.id)}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left transition cursor-pointer ${
                      ws.id === activeWorkspaceId
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-medium'
                        : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span className="truncate flex items-center gap-2">
                      <Folder className="h-3.5 w-3.5 shrink-0" />
                      {ws.name}
                    </span>
                    <span className="text-[10px] opacity-60">{ws.docCount}</span>
                  </button>
                ))}
                <div className="border-t border-zinc-200 dark:border-zinc-800 my-1" />
                <button
                  type="button"
                  onClick={() => {
                    const name = window.prompt(
                      'Rename current workspace:',
                      workspace.name || 'My Workspace'
                    );
                    if (name && name.trim()) {
                      renameWorkspace(activeWorkspaceId, name.trim());
                    }
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-medium cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Rename Current Workspace
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const name = window.prompt('New workspace folder name:');
                    if (name && name.trim()) {
                      createWorkspace(name.trim());
                    }
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 font-medium cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Workspace Folder
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Sync Status & Live Follow Toggle */}
          <button
            type="button"
            onClick={toggleLiveFollow}
            title={
              liveFollow
                ? 'Live Page Sync is ON (auto-scrolls when another device turns pages). Click to turn OFF.'
                : 'Live Page Sync is OFF (saves your page without auto-scrolling other open devices). Click to turn ON.'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
              !isOnline
                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                : liveFollow
                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {isOnline ? (
              <Wifi className="h-3 w-3" />
            ) : (
              <WifiOff className="h-3 w-3" />
            )}
            <span className="hidden sm:inline">
              {!isOnline
                ? 'Offline'
                : liveFollow
                  ? 'Live Sync: ON'
                  : 'Live Sync: OFF'}
            </span>
          </button>

          {/* Install App Button (when browser supports PWA install) */}
          {canInstall && (
            <button
              type="button"
              onClick={promptInstall}
              title="Install SYNCPDF App"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-500 transition cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Install</span>
            </button>
          )}

          {/* Drive Connection Pill with Tap/Hover Gmail Info & Account Switch */}
          <div className="relative group">
            <button
              type="button"
              onClick={() => setDriveMenuOpen((v) => !v)}
              title={
                driveConnected && driveEmail
                  ? `Connected to ${driveEmail}`
                  : 'Connect Google Drive'
              }
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                driveConnected
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                  : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
              }`}
            >
              <Cloud className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
              <span className="hidden sm:inline">
                {driveConnected ? 'Drive Connected' : 'Connect Drive'}
              </span>
            </button>

            <div
              className={`${
                driveMenuOpen ? 'block' : 'hidden group-hover:block'
              } absolute right-0 top-full pt-1.5 z-50 w-64`}
            >
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-lg p-3 text-xs space-y-2.5">
                <div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {driveConnected ? 'Connected Google Drive' : 'Not Connected'}
                  </p>
                  <p className="font-medium truncate mt-0.5">
                    {driveConnected
                      ? driveEmail || user.email || 'Google Account'
                      : 'Tap below to connect a Gmail account'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDriveMenuOpen(false);
                    reconnectDrive();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-medium hover:opacity-90 transition cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  {driveConnected ? 'Switch Gmail Account' : 'Connect Google Drive'}
                </button>
              </div>
            </div>
          </div>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            title="Toggle theme"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>

          {/* User Profile & Sign Out */}
          <div className="flex items-center gap-2 pl-2 border-l border-zinc-200 dark:border-zinc-800">
            {user.photoURL && (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User'}
                className="h-6 w-6 rounded-full"
              />
            )}
            <span className="hidden md:inline text-xs font-medium max-w-[140px] truncate">
              {user.displayName || user.email}
            </span>
            <button
              type="button"
              onClick={logout}
              title="Sign out"
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Multi-Tab Bar */}
      <TabBar
        tabs={orderedTabs}
        documents={workspace.documents}
        readingProgress={workspace.readingProgress}
        activeDocumentId={workspace.activeDocumentId}
        viewMode={viewMode}
        onSelectDashboard={() => setViewMode('dashboard')}
        onSelectTab={handleOpenDocument}
        onCloseTab={(tabId) => {
          markLocalAction();
          closeTab(
            user.uid,
            activeWorkspaceId,
            tabId,
            workspace.tabs,
            workspace.activeDocumentId
          );
        }}
        onReorderTabs={(ids) => {
          markLocalAction();
          reorderTabs(user.uid, activeWorkspaceId, ids);
        }}
        onOpenDrivePicker={() => setPickerOpen(true)}
      />

      {/* Body: Sidebar + Main View */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {sidebarOpen && (
          <>
            <div
              onClick={() => setSidebarOpen(false)}
              className="fixed inset-0 bg-black/40 z-30 md:hidden"
            />
            <aside className="fixed inset-y-0 left-0 z-40 w-72 md:static md:w-68 bg-white dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 flex flex-col shrink-0 shadow-xl md:shadow-none">
            <div className="p-2 border-b border-zinc-200 dark:border-zinc-800 flex gap-1 text-xs">
              <button
                type="button"
                onClick={() => setSidebarTab('docs')}
                className={`flex-1 py-1.5 rounded-lg font-medium cursor-pointer ${
                  sidebarTab === 'docs'
                    ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                Docs ({documentsList.length})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('bookmarks')}
                className={`flex-1 py-1.5 rounded-lg font-medium cursor-pointer ${
                  sidebarTab === 'bookmarks'
                    ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                Marks ({activeBookmarks.length})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('notes')}
                className={`flex-1 py-1.5 rounded-lg font-medium cursor-pointer ${
                  sidebarTab === 'notes'
                    ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                Notes ({activeAnnotations.length})
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {sidebarTab === 'docs' && (
                <>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition cursor-pointer mb-1"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add PDF from Drive
                  </button>
                  {documentsList.map((doc) => {
                    const isActive =
                      viewMode === 'reader' &&
                      workspace.activeDocumentId === doc.id;
                    const prog = workspace.readingProgress[doc.id];
                    const isDropTarget =
                      dragOverDocId === doc.id && draggedDocId !== doc.id;
                    return (
                      <div
                        key={doc.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggedDocId(doc.id);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', doc.id);
                        }}
                        onDragOver={(e) => {
                          if (!draggedDocId) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverDocId !== doc.id) {
                            setDragOverDocId(doc.id);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const sourceId =
                            draggedDocId || e.dataTransfer.getData('text/plain');
                          setDraggedDocId(null);
                          setDragOverDocId(null);
                          if (!sourceId || sourceId === doc.id) return;
                          const ids = documentsList.map((d) => d.id);
                          const fromIdx = ids.indexOf(sourceId);
                          const toIdx = ids.indexOf(doc.id);
                          if (fromIdx === -1 || toIdx === -1) return;
                          const [moved] = ids.splice(fromIdx, 1);
                          ids.splice(toIdx, 0, moved);
                          markLocalAction();
                          void reorderDocuments(user.uid, activeWorkspaceId, ids);
                        }}
                        onDragEnd={() => {
                          setDraggedDocId(null);
                          setDragOverDocId(null);
                        }}
                        className={`group flex items-center gap-1.5 px-2 py-2 rounded-xl text-xs transition ${
                          isActive
                            ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                            : 'hover:bg-zinc-100 dark:hover:bg-zinc-800/60'
                        } ${isDropTarget ? 'ring-2 ring-indigo-500' : ''} ${
                          draggedDocId === doc.id ? 'opacity-50' : ''
                        }`}
                      >
                        <span
                          title="Drag to reorder"
                          className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 cursor-grab active:cursor-grabbing shrink-0"
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </span>
                        <button
                          type="button"
                          onClick={() => handleOpenDocument(doc.id)}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="font-medium truncate">{doc.name}</div>
                          {prog && (
                            <div className="text-[10px] opacity-70 mt-0.5">
                              Page {prog.page}
                              {prog.totalPages ? ` of ${prog.totalPages}` : ''}
                            </div>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            removeDocumentFromWorkspace(
                              user.uid,
                              activeWorkspaceId,
                              doc.id,
                              workspace
                            )
                          }
                          title="Remove from workspace"
                          className="opacity-0 group-hover:opacity-100 p-1 rounded hover:text-red-500 cursor-pointer shrink-0"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </>
              )}

              {sidebarTab === 'bookmarks' && (
                <div className="space-y-1">
                  {activeBookmarks.length === 0 ? (
                    <p className="text-xs text-zinc-500 p-3 text-center">
                      {activeDoc
                        ? 'No bookmarks yet. Press B while reading.'
                        : 'Open a document to view bookmarks.'}
                    </p>
                  ) : (
                    activeBookmarks.map((bm) => (
                      <div
                        key={bm.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (activeDoc) {
                              saveReadingProgress(user.uid, activeWorkspaceId, {
                                documentId: activeDoc.id,
                                page: bm.page,
                                totalPages:
                                  workspace.readingProgress[activeDoc.id]
                                    ?.totalPages || 0,
                                scrollPosition: 0,
                                zoom:
                                  workspace.readingProgress[activeDoc.id]
                                    ?.zoom || 1.15,
                                fitMode:
                                  workspace.readingProgress[activeDoc.id]
                                    ?.fitMode || 'custom',
                                updatedAt: Date.now(),
                              });
                            }
                          }}
                          className="flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <BookmarkIcon className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                          <span className="truncate">{bm.title}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            deleteBookmark(user.uid, activeWorkspaceId, bm.id)
                          }
                          className="text-zinc-400 hover:text-red-500 cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {sidebarTab === 'notes' && (
                <div className="space-y-1.5">
                  {activeAnnotations.length === 0 ? (
                    <p className="text-xs text-zinc-500 p-3 text-center">
                      {activeDoc
                        ? 'No highlights or notes yet.'
                        : 'Open a document to view notes.'}
                    </p>
                  ) : (
                    activeAnnotations.map((ann) => (
                      <div
                        key={ann.id}
                        className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/70 dark:border-zinc-700/60 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400">
                            <Highlighter className="h-3 w-3" />
                            Page {ann.page}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              deleteAnnotation(user.uid, activeWorkspaceId, ann.id)
                            }
                            className="text-zinc-400 hover:text-red-500 cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                        {ann.text && (
                          <p className="italic text-zinc-600 dark:text-zinc-300">
                            &ldquo;{ann.text}&rdquo;
                          </p>
                        )}
                        {ann.note && <p>{ann.note}</p>}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </aside>
          </>
        )}

        <main className="flex-1 flex flex-col min-w-0 min-h-0">
          {viewMode === 'reader' && activeDoc ? (
            <PdfReader
              key={activeDoc.id}
              user={user}
              document={activeDoc}
              initialProgress={workspace.readingProgress[activeDoc.id]}
              liveFollow={liveFollow}
              bookmarks={activeBookmarks}
              annotations={activeAnnotations}
              onSaveProgress={(prog) =>
                saveReadingProgress(user.uid, activeWorkspaceId, prog)
              }
              onAddBookmark={(p, title) =>
                addBookmark(user.uid, activeWorkspaceId, activeDoc.id, p, title)
              }
              onDeleteBookmark={(bmId) =>
                deleteBookmark(user.uid, activeWorkspaceId, bmId)
              }
              onAddAnnotation={(input) =>
                addAnnotation(user.uid, activeWorkspaceId, {
                  ...input,
                  documentId: activeDoc.id,
                })
              }
              onDeleteAnnotation={(annId) =>
                deleteAnnotation(user.uid, activeWorkspaceId, annId)
              }
              onReconnectDrive={reconnectDrive}
              onRemoveDocument={async () => {
                await removeDocumentFromWorkspace(
                  user.uid,
                  activeWorkspaceId,
                  activeDoc.id,
                  workspace
                );
                setViewMode('dashboard');
              }}
            />
          ) : (
            <DashboardView
              workspace={workspace}
              activeWorkspaceId={activeWorkspaceId}
              workspacesList={workspacesList}
              onSwitchWorkspace={switchWorkspace}
              onCreateWorkspace={async (name) => {
                await createWorkspace(name);
              }}
              onRenameWorkspace={async (wsId, name) => {
                await renameWorkspace(wsId, name);
              }}
              onDeleteWorkspace={async (wsId) => {
                const fallback =
                  workspacesList.find((w) => w.id !== wsId)?.id || 'default';
                await deleteWorkspace(wsId, fallback);
              }}
              onOpenDocument={handleOpenDocument}
              onRemoveDocument={(id) =>
                removeDocumentFromWorkspace(
                  user.uid,
                  activeWorkspaceId,
                  id,
                  workspace
                )
              }
              onOpenDrivePicker={() => setPickerOpen(true)}
              onUploadFiles={handleFilesSelectedForUpload}
            />
          )}
        </main>
      </div>

      <DrivePickerModal
        open={pickerOpen}
        user={user}
        existingDocuments={workspace.documents}
        onClose={() => setPickerOpen(false)}
        onAddDocuments={handleAddDriveDocuments}
        onReconnectDrive={reconnectDrive}
      />

      <UploadToDriveModal
        open={uploadModalOpen}
        user={user}
        files={uploadFiles}
        workspacesList={workspacesList}
        activeWorkspaceId={activeWorkspaceId}
        onClose={() => {
          setUploadModalOpen(false);
          setUploadFiles([]);
        }}
        onStartUpload={handleStartBackgroundUpload}
        onReconnectDrive={reconnectDrive}
      />

      {uploadTask && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-50 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl px-4 py-3 flex items-center gap-3 text-xs">
          {uploadTask.status === 'uploading' && (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                  Uploading {uploadTask.completedCount + 1} of{' '}
                  {uploadTask.totalCount}
                </div>
                <div className="text-zinc-500 truncate">
                  {uploadTask.currentName}
                </div>
              </div>
            </>
          )}
          {uploadTask.status === 'done' && (
            <>
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                  Uploaded to Drive
                </div>
                <div className="text-zinc-500 truncate">
                  {uploadTask.currentName}
                </div>
              </div>
              {uploadTask.uploadedDocs.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    const targetWs = uploadTask.targetWorkspaceId;
                    const firstDoc = uploadTask.uploadedDocs[0];
                    setUploadTask(null);
                    if (targetWs !== activeWorkspaceId) {
                      await switchWorkspace(targetWs);
                    }
                    handleOpenDocument(firstDoc.id);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium shrink-0 cursor-pointer"
                >
                  View
                </button>
              )}
              <button
                type="button"
                onClick={() => setUploadTask(null)}
                aria-label="Dismiss"
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {uploadTask.status === 'error' && (
            <>
              <AlertCircle className="h-4 w-4 text-red-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="font-medium text-red-600 dark:text-red-400">
                  Upload failed
                </div>
                <div className="text-zinc-500 truncate">{uploadTask.error}</div>
              </div>
              {uploadTask.authRequired && (
                <button
                  type="button"
                  onClick={() => {
                    setUploadTask(null);
                    void reconnectDrive();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-medium shrink-0 cursor-pointer"
                >
                  Reconnect
                </button>
              )}
              <button
                type="button"
                onClick={() => setUploadTask(null)}
                aria-label="Dismiss"
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
