'use client';

import React, { useState } from 'react';
import { FileText, X, Plus, LayoutGrid } from 'lucide-react';
import {
  ReadingProgress,
  WorkspaceDocument,
  WorkspaceTab,
} from '@/types/workspace';

interface TabBarProps {
  tabs: WorkspaceTab[];
  documents: Record<string, WorkspaceDocument>;
  readingProgress: Record<string, ReadingProgress>;
  activeDocumentId: string | null;
  viewMode: 'dashboard' | 'reader';
  onSelectDashboard: () => void;
  onSelectTab: (documentId: string) => void;
  onCloseTab: (tabId: string) => void;
  onReorderTabs: (orderedTabIds: string[]) => void;
  onOpenDrivePicker: () => void;
}

export function TabBar({
  tabs,
  documents,
  readingProgress,
  activeDocumentId,
  viewMode,
  onSelectDashboard,
  onSelectTab,
  onCloseTab,
  onReorderTabs,
  onOpenDrivePicker,
}: TabBarProps) {
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);

  const handleDrop = (targetTabId: string) => {
    if (!draggedTabId || draggedTabId === targetTabId) return;
    const ids = tabs.map((t) => t.id);
    const fromIdx = ids.indexOf(draggedTabId);
    const toIdx = ids.indexOf(targetTabId);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, draggedTabId);
    setDraggedTabId(null);
    onReorderTabs(ids);
  };

  return (
    <div className="h-11 bg-zinc-100 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center px-2 gap-1 overflow-x-auto select-none">
      <button
        type="button"
        onClick={onSelectDashboard}
        className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition cursor-pointer ${
          viewMode === 'dashboard'
            ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs'
            : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/60'
        }`}
      >
        <LayoutGrid className="h-3.5 w-3.5" />
        Dashboard
      </button>

      <div className="h-4 w-px bg-zinc-300 dark:bg-zinc-700 mx-1 shrink-0" />

      <div className="flex items-center gap-1 flex-1 min-w-0 overflow-x-auto">
        {tabs.map((tab) => {
          const doc = documents[tab.documentId];
          if (!doc) return null;
          const isActive =
            viewMode === 'reader' && activeDocumentId === tab.documentId;
          const progress = readingProgress[tab.documentId];

          return (
            <div
              key={tab.id}
              draggable
              onDragStart={() => setDraggedTabId(tab.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDrop(tab.id)}
              onClick={() => onSelectTab(tab.documentId)}
              title={`${doc.name}${progress ? ` (Page ${progress.page})` : ''}`}
              className={`group h-8 min-w-[140px] max-w-[220px] px-2.5 rounded-lg flex items-center gap-2 text-xs transition cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-xs border border-zinc-200/80 dark:border-zinc-700'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/50'
              }`}
            >
              <FileText className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
              <span className="truncate flex-1 font-medium">{doc.name}</span>
              {progress && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-700 text-zinc-500 dark:text-zinc-300 shrink-0">
                  p.{progress.page}
                </span>
              )}
              <button
                type="button"
                aria-label={`Close ${doc.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.id);
                }}
                className="p-0.5 rounded hover:bg-zinc-200 dark:hover:bg-zinc-700 opacity-60 group-hover:opacity-100 transition cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={onOpenDrivePicker}
          title="Add PDF from Google Drive"
          className="h-8 w-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
