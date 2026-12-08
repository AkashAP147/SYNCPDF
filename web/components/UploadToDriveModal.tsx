'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  X,
  Upload,
  Folder,
  FolderPlus,
  ChevronRight,
  ArrowLeft,
  Loader2,
  FileText,
  RefreshCw,
} from 'lucide-react';
import {
  DriveFileItem,
  WorkspaceSummary,
} from '@/types/workspace';
import {
  createDriveFolder,
  listDrivePdfs,
  uploadPdfToDrive,
} from '@/services/driveClient';
import { formatBytes } from '@/lib/format';

const FOLDER_MIME = 'application/vnd.google-apps.folder';

interface UploadToDriveModalProps {
  open: boolean;
  user: User;
  files: File[];
  workspacesList: WorkspaceSummary[];
  activeWorkspaceId: string;
  onClose: () => void;
  onUploaded: (
    targetWorkspaceId: string,
    uploadedFiles: DriveFileItem[]
  ) => Promise<void>;
  onReconnectDrive: () => Promise<void>;
}

export function UploadToDriveModal({
  open,
  user,
  files,
  workspacesList,
  activeWorkspaceId,
  onClose,
  onUploaded,
  onReconnectDrive,
}: UploadToDriveModalProps) {
  const [targetWorkspaceId, setTargetWorkspaceId] = useState(activeWorkspaceId);
  const [breadcrumbs, setBreadcrumbs] = useState<
    Array<{ id: string; name: string }>
  >([{ id: 'root', name: 'My Drive' }]);
  const [folders, setFolders] = useState<DriveFileItem[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);

  const currentFolder = breadcrumbs[breadcrumbs.length - 1] || {
    id: 'root',
    name: 'My Drive',
  };

  useEffect(() => {
    setTargetWorkspaceId(activeWorkspaceId);
  }, [activeWorkspaceId, open]);

  const loadFolders = useCallback(
    async (folderId: string) => {
      setLoadingFolders(true);
      setError(null);
      setAuthRequired(false);
      try {
        const res = await listDrivePdfs(user, '', folderId);
        setFolders(res.files.filter((f) => f.mimeType === FOLDER_MIME));
      } catch (err) {
        const code = (err as Error & { code?: string }).code;
        if (code === 'DRIVE_AUTH_REQUIRED') {
          setAuthRequired(true);
        }
        setError(
          err instanceof Error ? err.message : 'Unable to load Drive folders.'
        );
      } finally {
        setLoadingFolders(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (open) {
      setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
      setError(null);
      setAuthRequired(false);
      loadFolders('root');
    }
  }, [open, loadFolders]);

  if (!open) return null;

  const openFolder = (folder: DriveFileItem) => {
    const next = [...breadcrumbs, { id: folder.id, name: folder.name }];
    setBreadcrumbs(next);
    loadFolders(folder.id);
  };

  const navigateTo = (idx: number) => {
    const next = breadcrumbs.slice(0, idx + 1);
    setBreadcrumbs(next);
    loadFolders(next[next.length - 1].id);
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim() || creatingFolder) return;
    setCreatingFolder(true);
    setError(null);
    try {
      const created = await createDriveFolder(
        user,
        newFolderName.trim(),
        currentFolder.id
      );
      setNewFolderName('');
      setFolders((prev) => [created, ...prev]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create Drive folder.'
      );
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleUpload = async () => {
    if (files.length === 0 || uploading) return;
    setUploading(true);
    setError(null);
    setAuthRequired(false);
    const uploaded: DriveFileItem[] = [];
    try {
      for (let i = 0; i < files.length; i += 1) {
        setUploadProgress(
          `Uploading ${i + 1} of ${files.length}: ${files[i].name}...`
        );
        const item = await uploadPdfToDrive(user, files[i], currentFolder.id);
        uploaded.push(item);
      }
      await onUploaded(targetWorkspaceId, uploaded);
      onClose();
    } catch (err) {
      const code = (err as Error & { code?: string }).code;
      if (code === 'DRIVE_AUTH_REQUIRED') {
        setAuthRequired(true);
      }
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      setUploadProgress('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl max-w-lg w-full flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h2 className="text-base font-semibold">Upload PDF to Google Drive</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Choose the SYNCPDF workspace and Google Drive destination folder.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Files list */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Selected Files ({files.length})
            </label>
            <div className="max-h-24 overflow-y-auto space-y-1">
              {files.map((f, idx) => (
                <div
                  key={`${f.name}-${idx}`}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-xs"
                >
                  <FileText className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                  <span className="truncate flex-1 font-medium">{f.name}</span>
                  <span className="text-zinc-500 shrink-0">
                    {formatBytes(f.size)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Target SYNCPDF Workspace */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Add to SYNCPDF Workspace
            </label>
            <select
              value={targetWorkspaceId}
              onChange={(e) => setTargetWorkspaceId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-transparent focus:border-indigo-500 focus:outline-hidden"
            >
              {workspacesList.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({ws.docCount} PDFs)
                </option>
              ))}
            </select>
          </div>

          {/* Target Google Drive Folder */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Save in Google Drive Folder:{' '}
              <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                {currentFolder.name}
              </span>
            </label>

            <div className="flex items-center gap-1 text-xs bg-zinc-50 dark:bg-zinc-800/60 px-2.5 py-1.5 rounded-xl overflow-x-auto">
              {breadcrumbs.length > 1 && (
                <button
                  type="button"
                  onClick={() => navigateTo(breadcrumbs.length - 2)}
                  className="p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
              )}
              {breadcrumbs.map((b, idx) => (
                <React.Fragment key={b.id}>
                  {idx > 0 && <ChevronRight className="h-3 w-3 text-zinc-400" />}
                  <button
                    type="button"
                    onClick={() => navigateTo(idx)}
                    className={`px-1.5 py-0.5 rounded cursor-pointer ${
                      idx === breadcrumbs.length - 1
                        ? 'font-semibold text-indigo-600 dark:text-indigo-400'
                        : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    {b.name}
                  </button>
                </React.Fragment>
              ))}
            </div>

            <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl max-h-40 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800">
              {loadingFolders ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-zinc-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading folders...
                </div>
              ) : folders.length === 0 ? (
                <div className="py-5 text-center text-xs text-zinc-500">
                  No subfolders inside {currentFolder.name}. Upload will save here.
                </div>
              ) : (
                folders.map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => openFolder(folder)}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800/60 cursor-pointer"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Folder className="h-4 w-4 text-amber-500 shrink-0" />
                      <span className="truncate font-medium">{folder.name}</span>
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                  </button>
                ))
              )}
            </div>

            {/* Create New Drive Folder */}
            <form onSubmit={handleCreateFolder} className="flex gap-2">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder={`New folder inside ${currentFolder.name}...`}
                className="flex-1 px-3 py-1.5 text-xs rounded-xl bg-zinc-100 dark:bg-zinc-800 focus:outline-hidden"
              />
              <button
                type="submit"
                disabled={!newFolderName.trim() || creatingFolder}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Create
              </button>
            </form>
          </div>

          {error && (
            <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300 space-y-2">
              <p>{error}</p>
              {authRequired && (
                <button
                  type="button"
                  onClick={async () => {
                    await onReconnectDrive();
                    loadFolders(currentFolder.id);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-medium cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Reconnect Drive with Upload Permission
                </button>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-4 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <span className="text-xs text-zinc-500 truncate">{uploadProgress}</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={uploading}
              className="px-4 py-2 text-sm rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleUpload}
              disabled={uploading || files.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              Upload &amp; Add
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
