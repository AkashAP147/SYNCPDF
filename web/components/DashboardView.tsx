'use client';

import React, { useMemo, useState } from 'react';
import {
  FileText,
  Plus,
  Search,
  BookOpen,
  Clock,
  Trash2,
  Bookmark as BookmarkIcon,
  Highlighter,
  ExternalLink,
  Folder,
  FolderPlus,
  Pencil,
  Upload,
} from 'lucide-react';
import { WorkspaceState, WorkspaceSummary } from '@/types/workspace';
import { formatBytes, formatRelativeTime } from '@/lib/format';

interface DashboardViewProps {
  workspace: WorkspaceState;
  activeWorkspaceId: string;
  workspacesList: WorkspaceSummary[];
  onSwitchWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: (name: string) => Promise<void>;
  onRenameWorkspace: (workspaceId: string, name: string) => Promise<void>;
  onDeleteWorkspace: (workspaceId: string) => Promise<void>;
  onOpenDocument: (documentId: string) => void;
  onRemoveDocument: (documentId: string) => void;
  onOpenDrivePicker: () => void;
  onUploadFiles: (files: FileList) => void;
}

export function DashboardView({
  workspace,
  activeWorkspaceId,
  workspacesList,
  onSwitchWorkspace,
  onCreateWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
  onOpenDocument,
  onRemoveDocument,
  onOpenDrivePicker,
  onUploadFiles,
}: DashboardViewProps) {
  const [search, setSearch] = useState('');
  const [newWsName, setNewWsName] = useState('');
  const [creatingWs, setCreatingWs] = useState(false);

  const documents = useMemo(
    () => Object.values(workspace.documents),
    [workspace.documents]
  );

  const recentlyRead = useMemo(() => {
    return [...documents]
      .filter((doc) => workspace.readingProgress[doc.id])
      .sort((a, b) => {
        const pa = workspace.readingProgress[a.id]?.updatedAt ?? 0;
        const pb = workspace.readingProgress[b.id]?.updatedAt ?? 0;
        return pb - pa;
      })
      .slice(0, 4);
  }, [documents, workspace.readingProgress]);

  const recentlyOpened = useMemo(() => {
    const tabByDoc = new Map(
      Object.values(workspace.tabs).map((t) => [t.documentId, t])
    );
    return [...documents]
      .sort((a, b) => {
        const ta = tabByDoc.get(a.id)?.lastOpenedAt ?? a.addedAt;
        const tb = tabByDoc.get(b.id)?.lastOpenedAt ?? b.addedAt;
        return tb - ta;
      })
      .slice(0, 4);
  }, [documents, workspace.tabs]);

  const filteredDocuments = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...documents].sort((a, b) => b.addedAt - a.addedAt);
    if (!q) return sorted;
    return sorted.filter((d) => d.name.toLowerCase().includes(q));
  }, [documents, search]);

  const continueDoc = useMemo(() => {
    if (workspace.activeDocumentId && workspace.documents[workspace.activeDocumentId]) {
      return workspace.documents[workspace.activeDocumentId];
    }
    return recentlyRead[0] ?? documents[0] ?? null;
  }, [workspace.activeDocumentId, workspace.documents, recentlyRead, documents]);

  const continueProgress = continueDoc
    ? workspace.readingProgress[continueDoc.id]
    : undefined;

  const totalBookmarks = Object.keys(workspace.bookmarks).length;
  const totalAnnotations = Object.keys(workspace.annotations).length;

  return (
    <div className="flex-1 overflow-y-auto bg-zinc-50 dark:bg-zinc-950">
      <div className="max-w-6xl mx-auto px-3.5 sm:px-6 py-5 sm:py-8 space-y-6 sm:space-y-8">
        {/* Header & Primary Action */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {workspace.name || 'My Workspace'}
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Synchronized across desktop and Android • PDFs stored in Google Drive
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-medium hover:opacity-90 transition shadow-xs cursor-pointer">
              <Upload className="h-4 w-4" />
              Upload PDF
              <input
                type="file"
                accept="application/pdf,.pdf"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    onUploadFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
            </label>
            <button
              type="button"
              onClick={onOpenDrivePicker}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-500 transition shadow-xs cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add from Drive
            </button>
          </div>
        </div>

        {/* Workspace Folders */}
        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Folder className="h-4 w-4 text-indigo-500" />
              Workspace Folders
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newWsName.trim() || creatingWs) return;
                setCreatingWs(true);
                try {
                  await onCreateWorkspace(newWsName.trim());
                  setNewWsName('');
                } finally {
                  setCreatingWs(false);
                }
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="New workspace folder..."
                className="px-3 py-1.5 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 focus:outline-hidden"
              />
              <button
                type="submit"
                disabled={!newWsName.trim() || creatingWs}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Create
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {workspacesList.map((ws) => {
              const isActive = ws.id === activeWorkspaceId;
              return (
                <div
                  key={ws.id}
                  onClick={() => onSwitchWorkspace(ws.id)}
                  className={`group rounded-2xl border p-3.5 transition cursor-pointer flex items-start justify-between gap-2 ${
                    isActive
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-500'
                      : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Folder
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-amber-500'
                        }`}
                      />
                      <span className="text-sm font-medium truncate">
                        {ws.name}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                      {ws.docCount} PDFs • {ws.tabCount} open tabs
                    </p>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const nextName = window.prompt(
                          'Rename workspace folder:',
                          ws.name
                        );
                        if (nextName && nextName.trim()) {
                          onRenameWorkspace(ws.id, nextName.trim());
                        }
                      }}
                      title="Rename workspace folder"
                      className="sm:opacity-0 sm:group-hover:opacity-100 p-1 rounded text-zinc-400 hover:text-indigo-500 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {workspacesList.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteWorkspace(ws.id);
                        }}
                        title="Delete workspace folder"
                        className="sm:opacity-0 sm:group-hover:opacity-100 p-1 rounded text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Summary Metrics + Continue Reading */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                Continue Reading
              </span>
              {continueProgress && (
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  Updated {formatRelativeTime(continueProgress.updatedAt)}
                </span>
              )}
            </div>

            {continueDoc ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0 space-y-1.5">
                  <h2 className="text-lg font-semibold truncate">
                    {continueDoc.name}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {continueProgress
                      ? `Page ${continueProgress.page}${
                          continueProgress.totalPages
                            ? ` of ${continueProgress.totalPages}`
                            : ''
                        } • ${Math.round(continueProgress.zoom * 100)}% zoom`
                      : 'Not started yet'}
                  </p>
                  {continueProgress && continueProgress.totalPages > 0 && (
                    <div className="w-64 max-w-full h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 rounded-full transition-all"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (continueProgress.page /
                                continueProgress.totalPages) *
                                100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenDocument(continueDoc.id)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-medium hover:opacity-90 transition cursor-pointer shrink-0"
                >
                  <BookOpen className="h-4 w-4" />
                  Resume
                </button>
              </div>
            ) : (
              <div className="py-4 text-sm text-zinc-500">
                No documents in your workspace yet. Add PDFs from Google Drive to get started.
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 lg:grid-cols-1 gap-3">
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Documents</p>
                <p className="text-xl font-semibold mt-0.5">{documents.length}</p>
              </div>
              <FileText className="h-5 w-5 text-indigo-500" />
            </div>
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Bookmarks</p>
                <p className="text-xl font-semibold mt-0.5">{totalBookmarks}</p>
              </div>
              <BookmarkIcon className="h-5 w-5 text-amber-500" />
            </div>
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Annotations</p>
                <p className="text-xl font-semibold mt-0.5">{totalAnnotations}</p>
              </div>
              <Highlighter className="h-5 w-5 text-emerald-500" />
            </div>
          </div>
        </div>

        {/* Recently Read & Recently Opened */}
        {recentlyRead.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Clock className="h-4 w-4 text-zinc-400" />
              Recently Read
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {recentlyRead.map((doc) => {
                const prog = workspace.readingProgress[doc.id];
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => onOpenDocument(doc.id)}
                    className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 text-left hover:border-indigo-400 dark:hover:border-indigo-500 transition cursor-pointer space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <FileText className="h-5 w-5 text-indigo-500" />
                      {prog && (
                        <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                          Page {prog.page}
                          {prog.totalPages ? `/${prog.totalPages}` : ''}
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-medium truncate">{doc.name}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      {prog ? formatRelativeTime(prog.updatedAt) : formatBytes(doc.size)}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Recently Opened */}
        {recentlyOpened.length > 0 && (
          <section className="space-y-3">
            <div className="text-sm font-semibold">Recently Opened</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {recentlyOpened.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => onOpenDocument(doc.id)}
                  className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 text-left hover:border-zinc-400 dark:hover:border-zinc-600 transition cursor-pointer space-y-1.5"
                >
                  <div className="text-sm font-medium truncate">{doc.name}</div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">
                    {formatBytes(doc.size)} • Added {formatRelativeTime(doc.addedAt)}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* All Workspace Documents */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-semibold">
              All Workspace Documents ({filteredDocuments.length})
            </h2>
            <div className="relative w-full sm:w-72">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter workspace documents..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:border-indigo-500 focus:outline-hidden"
              />
            </div>
          </div>

          {filteredDocuments.length === 0 ? (
            <div className="bg-white dark:bg-zinc-900 border border-dashed border-zinc-300 dark:border-zinc-700 rounded-2xl p-10 text-center space-y-3">
              <FileText className="h-8 w-8 text-zinc-400 mx-auto" />
              <p className="text-sm text-zinc-500">
                {documents.length === 0
                  ? 'Your workspace is empty. Add PDFs from your Google Drive.'
                  : 'No documents match your filter.'}
              </p>
              {documents.length === 0 && (
                <button
                  type="button"
                  onClick={onOpenDrivePicker}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-500 transition cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Add PDFs
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl divide-y divide-zinc-200 dark:divide-zinc-800 overflow-hidden">
              {filteredDocuments.map((doc) => {
                const prog = workspace.readingProgress[doc.id];
                const isOpenTab = Object.values(workspace.tabs).some(
                  (t) => t.documentId === doc.id
                );

                return (
                  <div
                    key={doc.id}
                    className="flex items-center gap-4 px-5 py-3.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition"
                  >
                    <div className="h-9 w-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <FileText className="h-4 w-4" />
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="text-sm font-medium truncate flex items-center gap-2">
                        <span>{doc.name}</span>
                        {isOpenTab && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                            Open tab
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 flex flex-wrap items-center gap-2 mt-0.5">
                        <span>{formatBytes(doc.size)}</span>
                        <span>•</span>
                        <span>Drive modified {formatRelativeTime(doc.modifiedTime)}</span>
                        {prog && (
                          <>
                            <span>•</span>
                            <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                              Last read: Page {prog.page}
                              {prog.totalPages ? ` / ${prog.totalPages}` : ''}
                            </span>
                          </>
                        )}
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={`https://drive.google.com/file/d/${encodeURIComponent(doc.driveFileId)}/view`}
                        target="_blank"
                        rel="noreferrer"
                        title="Open original in Google Drive"
                        className="p-2 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                      <button
                        type="button"
                        onClick={() => onRemoveDocument(doc.id)}
                        title="Remove from SYNCPDF workspace (keeps original in Google Drive)"
                        className="p-2 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
