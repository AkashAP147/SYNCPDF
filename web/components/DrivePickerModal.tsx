'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  X,
  Search,
  FileText,
  Folder,
  ChevronRight,
  ArrowLeft,
  Check,
  RefreshCw,
  AlertCircle,
  Loader2,
  Plus,
  Link as LinkIcon,
} from 'lucide-react';
import { DriveFileItem, WorkspaceDocument } from '@/types/workspace';
import {
  checkDriveFileAccess,
  extractDriveFileId,
  listDrivePdfs,
} from '@/services/driveClient';
import { formatBytes, formatRelativeTime } from '@/lib/format';

const FOLDER_MIME = 'application/vnd.google-apps.folder';

interface BreadcrumbItem {
  id: string;
  name: string;
}

interface DrivePickerModalProps {
  open: boolean;
  user: User;
  existingDocuments: Record<string, WorkspaceDocument>;
  onClose: () => void;
  onAddDocuments: (files: DriveFileItem[]) => Promise<void>;
  onReconnectDrive: () => Promise<void>;
}

export function DrivePickerModal({
  open,
  user,
  existingDocuments,
  onClose,
  onAddDocuments,
  onReconnectDrive,
}: DrivePickerModalProps) {
  const [query, setQuery] = useState('');
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [selectedFilesMap, setSelectedFilesMap] = useState<
    Record<string, DriveFileItem>
  >({});
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [linkInput, setLinkInput] = useState('');
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);

  const currentFolderId = breadcrumbs[breadcrumbs.length - 1]?.id || 'root';

  const existingDriveIds = new Set(
    Object.values(existingDocuments).map((d) => d.driveFileId)
  );

  const fetchFiles = useCallback(
    async (searchQuery: string, folderId: string) => {
      setLoading(true);
      setError(null);
      setAuthRequired(false);
      try {
        const res = await listDrivePdfs(user, searchQuery, folderId);
        setFiles(res.files);
      } catch (err) {
        const code = (err as Error & { code?: string }).code;
        if (code === 'DRIVE_AUTH_REQUIRED') {
          setAuthRequired(true);
        }
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load Google Drive files.'
        );
      } finally {
        setLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (open) {
      setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
      setQuery('');
      setSelectedFilesMap({});
      fetchFiles('', 'root');
    }
  }, [open, fetchFiles]);

  if (!open) return null;

  const openFolder = (folder: DriveFileItem) => {
    setQuery('');
    const next = [...breadcrumbs, { id: folder.id, name: folder.name }];
    setBreadcrumbs(next);
    fetchFiles('', folder.id);
  };

  const navigateToBreadcrumb = (index: number) => {
    setQuery('');
    const next = breadcrumbs.slice(0, index + 1);
    setBreadcrumbs(next);
    fetchFiles('', next[next.length - 1].id);
  };

  const toggleSelection = (file: DriveFileItem) => {
    if (existingDriveIds.has(file.id)) return;
    setSelectedFilesMap((prev) => {
      const next = { ...prev };
      if (next[file.id]) {
        delete next[file.id];
      } else {
        next[file.id] = file;
      }
      return next;
    });
  };

  const selectedCount = Object.keys(selectedFilesMap).length;

  const handleAddSelected = async () => {
    const picked = Object.values(selectedFilesMap);
    if (picked.length === 0) return;
    setAdding(true);
    try {
      await onAddDocuments(picked);
      onClose();
    } finally {
      setAdding(false);
    }
  };

  const handleAddByLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkError(null);
    const fileId = extractDriveFileId(linkInput);
    if (!fileId) {
      setLinkError('Invalid Google Drive link or file ID.');
      return;
    }
    if (existingDriveIds.has(fileId)) {
      setLinkError('This PDF is already in your workspace.');
      return;
    }

    setLinkLoading(true);
    try {
      const check = await checkDriveFileAccess(user, fileId);
      if (!check.accessible || !check.file) {
        setLinkError(
          check.error ||
            "Cannot access this Drive link. Connect Google Drive or ask the owner to set it to 'Anyone with the link'."
        );
        return;
      }
      await onAddDocuments([check.file]);
      setLinkInput('');
      onClose();
    } catch (err) {
      setLinkError(
        err instanceof Error ? err.message : 'Failed to import Drive link.'
      );
    } finally {
      setLinkLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl max-w-2xl w-full flex flex-col max-h-[82vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h2 className="text-lg font-semibold">Add PDFs from Google Drive</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Browse folders or search PDFs. Originals stay in your Google Drive.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Paste Shared Google Drive Link */}
        <form
          onSubmit={handleAddByLink}
          className="px-6 py-3 bg-indigo-50/60 dark:bg-indigo-950/20 border-b border-zinc-200 dark:border-zinc-800 space-y-1.5"
        >
          <div className="flex gap-2">
            <div className="relative flex-1">
              <LinkIcon className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-indigo-500" />
              <input
                type="text"
                value={linkInput}
                onChange={(e) => {
                  setLinkInput(e.target.value);
                  setLinkError(null);
                }}
                placeholder="Paste any shared Google Drive PDF link..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 focus:border-indigo-500 focus:outline-hidden"
              />
            </div>
            <button
              type="submit"
              disabled={!linkInput.trim() || linkLoading}
              className="px-4 py-2 text-sm font-medium rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 transition disabled:opacity-40 cursor-pointer shrink-0 inline-flex items-center gap-1.5"
            >
              {linkLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Open Link
            </button>
          </div>
          {linkError && (
            <p className="text-xs text-red-600 dark:text-red-400">{linkError}</p>
          )}
        </form>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchFiles(query, currentFolderId);
          }}
          className="px-6 py-3 border-b border-zinc-200 dark:border-zinc-800 flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search all folders & PDFs by name..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-transparent focus:border-indigo-500 focus:outline-hidden"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 text-sm font-medium rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 transition cursor-pointer"
          >
            Search
          </button>
        </form>

        {/* Folder Breadcrumbs */}
        {!query.trim() && (
          <div className="px-6 py-2 bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-1 text-xs overflow-x-auto">
            {breadcrumbs.length > 1 && (
              <button
                type="button"
                onClick={() => navigateToBreadcrumb(breadcrumbs.length - 2)}
                className="p-1 mr-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
                title="Go up one folder"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
            )}
            {breadcrumbs.map((crumb, idx) => (
              <React.Fragment key={crumb.id}>
                {idx > 0 && (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                )}
                <button
                  type="button"
                  onClick={() => navigateToBreadcrumb(idx)}
                  className={`px-2 py-1 rounded-md truncate max-w-[160px] cursor-pointer ${
                    idx === breadcrumbs.length - 1
                      ? 'font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
                  }`}
                >
                  {crumb.name}
                </button>
              </React.Fragment>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-zinc-500 gap-3">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
              <span className="text-sm">Loading Google Drive...</span>
            </div>
          ) : error ? (
            <div className="py-10 px-4 flex flex-col items-center text-center gap-3">
              <AlertCircle className="h-8 w-8 text-amber-500" />
              <p className="text-sm text-zinc-600 dark:text-zinc-300 max-w-md">
                {error}
              </p>
              {authRequired ? (
                <button
                  type="button"
                  onClick={async () => {
                    await onReconnectDrive();
                    fetchFiles(query, currentFolderId);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-500 transition cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" />
                  Reconnect Google Drive
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => fetchFiles(query, currentFolderId)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-sm font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          ) : files.length === 0 ? (
            <div className="py-16 text-center text-sm text-zinc-500">
              {query.trim()
                ? 'No folders or PDFs match your search.'
                : 'This folder has no subfolders or PDF files.'}
            </div>
          ) : (
            files.map((file) => {
              const isFolder = file.mimeType === FOLDER_MIME;
              if (isFolder) {
                return (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() => openFolder(file)}
                    className="w-full flex items-center gap-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 text-left transition cursor-pointer"
                  >
                    <div className="h-9 w-9 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <Folder className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{file.name}</div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Folder • Modified {formatRelativeTime(file.modifiedTime)}
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-zinc-400 shrink-0" />
                  </button>
                );
              }

              const alreadyAdded = existingDriveIds.has(file.id);
              const isSelected = Boolean(selectedFilesMap[file.id]);
              return (
                <button
                  key={file.id}
                  type="button"
                  disabled={alreadyAdded}
                  onClick={() => toggleSelection(file)}
                  className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left transition ${
                    alreadyAdded
                      ? 'border-zinc-200 dark:border-zinc-800 opacity-55 cursor-default'
                      : isSelected
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 cursor-pointer'
                        : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 cursor-pointer'
                  }`}
                >
                  <div
                    className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-indigo-600 text-white'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500'
                    }`}
                  >
                    {isSelected || alreadyAdded ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <FileText className="h-4 w-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{file.name}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center gap-2 mt-0.5">
                      <span>{formatBytes(file.size)}</span>
                      <span>•</span>
                      <span>Modified {formatRelativeTime(file.modifiedTime)}</span>
                      <span>•</span>
                      <span>PDF</span>
                    </div>
                  </div>
                  {alreadyAdded && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                      In workspace
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="px-6 py-4 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <span className="text-xs text-zinc-500">{selectedCount} selected</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedCount === 0 || adding}
              onClick={handleAddSelected}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 transition disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              {adding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Add to Workspace
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
