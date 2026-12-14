'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  Search,
  Bookmark as BookmarkIcon,
  Highlighter,
  StickyNote,
  Download,
  ExternalLink,
  AlertTriangle,
  RefreshCw,
  Loader2,
  Columns2,
  Scan,
  Trash2,
  ScrollText,
  File as FileIcon,
} from 'lucide-react';
import {
  Annotation,
  Bookmark,
  FitMode,
  ReadingProgress,
  WorkspaceDocument,
} from '@/types/workspace';
import {
  checkDriveFileAccess,
  getDriveAuthHeadersForPdfJs,
} from '@/services/driveClient';
import { getCachedPdfBytes, setCachedPdfBytes } from '@/lib/pdfCache';
import { getDeviceId } from '@/lib/device';
import { useDebouncedCallback } from '@/hooks/useDebouncedCallback';
import { PdfPageView } from './PdfPageView';

const EMPTY_ANNOTATIONS: Annotation[] = [];

interface PdfReaderProps {
  user: User;
  document: WorkspaceDocument;
  initialProgress?: ReadingProgress;
  liveFollow?: boolean;
  bookmarks: Bookmark[];
  annotations: Annotation[];
  onSaveProgress: (progress: Omit<ReadingProgress, 'deviceId'>) => void;
  onAddBookmark: (page: number, title: string) => void;
  onDeleteBookmark: (bookmarkId: string) => void;
  onAddAnnotation: (input: {
    page: number;
    type: 'highlight' | 'note';
    text: string;
    note: string;
    color: string;
    rects: Array<{ x: number; y: number; width: number; height: number }>;
  }) => void;
  onDeleteAnnotation: (annotationId: string) => void;
  onReconnectDrive: () => Promise<void>;
  onRemoveDocument: () => void;
}

type PdfDocumentProxy = import('pdfjs-dist').PDFDocumentProxy;

export function PdfReader({
  user,
  document: doc,
  initialProgress,
  liveFollow = false,
  bookmarks,
  annotations,
  onSaveProgress,
  onAddBookmark,
  onDeleteBookmark,
  onAddAnnotation,
  onDeleteAnnotation,
  onReconnectDrive,
  onRemoveDocument,
}: PdfReaderProps) {
  const annotationsByPage = useMemo(() => {
    const map = new Map<number, Annotation[]>();
    for (const a of annotations) {
      const list = map.get(a.page);
      if (list) list.push(a);
      else map.set(a.page, [a]);
    }
    return map;
  }, [annotations]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const pagesContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const programmaticScrollRef = useRef(false);
  const zoomingLockRef = useRef(false);
  const zoomingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const effectiveScaleRef = useRef(1.15);

  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [baseSize, setBaseSize] = useState<{ width: number; height: number }>({
    width: 612,
    height: 792,
  });
  const [containerSize, setContainerSize] = useState<{
    width: number;
    height: number;
  }>({ width: 900, height: 700 });

  const [status, setStatus] = useState<'checking' | 'loading' | 'ready' | 'error'>(
    'checking'
  );
  const [errorInfo, setErrorInfo] = useState<{
    message: string;
    code?: string;
  } | null>(null);

  const [numPages, setNumPages] = useState(initialProgress?.totalPages || 0);
  const [page, setPage] = useState(initialProgress?.page || 1);
  const [pageInput, setPageInput] = useState(String(initialProgress?.page || 1));
  const [zoom, setZoom] = useState(initialProgress?.zoom || 1.15);
  const [fitMode, setFitMode] = useState<FitMode>(() => {
    if (initialProgress?.fitMode) return initialProgress.fitMode;
    if (typeof window !== 'undefined' && window.innerWidth < 768) return 'width';
    return 'custom';
  });
  const [scrollMode, setScrollMode] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenToolbarVisible, setFullscreenToolbarVisible] = useState(true);
  const readerRootRef = useRef<HTMLDivElement | null>(null);

  // Search inside PDF
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<number[]>([]);
  const [searchIndex, setSearchIndex] = useState(0);
  const [searching, setSearching] = useState(false);

  // Annotation / Note creation
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteType, setNoteType] = useState<'highlight' | 'note'>('note');
  const [noteText, setNoteText] = useState('');
  const [noteComment, setNoteComment] = useState('');

  // Track container dimensions for Fit-to-Width / Fit-to-Page
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      setContainerSize({ width: el.clientWidth, height: el.clientHeight });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const initialOffsetRef = useRef(initialProgress?.scrollPosition || 0);
  initialOffsetRef.current = initialProgress?.scrollPosition || 0;

  const getPageOffsetRatio = useCallback((targetPage: number): number => {
    const container = containerRef.current;
    const pageEl = pageRefs.current.get(targetPage);
    if (!container || !pageEl || pageEl.offsetHeight <= 0) return 0;
    const raw =
      (container.scrollTop + container.clientHeight / 2 - pageEl.offsetTop) /
      pageEl.offsetHeight;
    return Number(Math.min(Math.max(raw, 0), 1).toFixed(4));
  }, []);

  const { debounced: debouncedSave, flush: flushSave, cancel: cancelSave } =
    useDebouncedCallback((next: Omit<ReadingProgress, 'deviceId'>) => {
      onSaveProgress({
        ...next,
        scrollPosition: getPageOffsetRatio(next.page),
      });
    }, 600);

  const scrollToSection = useCallback(
    (targetPage: number, offsetRatio: number, smooth: boolean) => {
      const container = containerRef.current;
      const pageEl = pageRefs.current.get(targetPage);
      if (!container || !pageEl) return;
      cancelSave();
      setPage(targetPage);
      setPageInput(String(targetPage));
      const safeRatio = offsetRatio > 1 ? 0 : Math.min(Math.max(offsetRatio, 0), 1);
      const targetTop = Math.max(
        0,
        pageEl.offsetTop +
          safeRatio * pageEl.offsetHeight -
          container.clientHeight / 2
      );
      programmaticScrollRef.current = true;
      container.scrollTo({
        top: targetTop,
        behavior: smooth ? 'smooth' : 'auto',
      });
      setTimeout(
        () => {
          programmaticScrollRef.current = false;
        },
        smooth ? 700 : 300
      );
    },
    [cancelSave]
  );

  // Sync incoming remote progress only from OTHER devices when Live Follow is enabled
  const lastLocalUpdateRef = useRef<number>(initialProgress?.updatedAt ?? 0);
  const pendingRemoteScrollRef = useRef<{ page: number; offset: number } | null>(
    null
  );
  useEffect(() => {
    if (!liveFollow || !initialProgress) return;
    if (initialProgress.deviceId === getDeviceId()) return;
    if (initialProgress.updatedAt > lastLocalUpdateRef.current) {
      lastLocalUpdateRef.current = initialProgress.updatedAt;
      const nextZoom = initialProgress.zoom || 1.15;
      const nextFit = initialProgress.fitMode || 'custom';
      const zoomChanged = nextZoom !== zoom || nextFit !== fitMode;
      setPage(initialProgress.page);
      setPageInput(String(initialProgress.page));
      setZoom(nextZoom);
      setFitMode(nextFit);
      if (scrollMode) {
        if (zoomChanged) {
          pendingRemoteScrollRef.current = {
            page: initialProgress.page,
            offset: initialProgress.scrollPosition || 0,
          };
        } else {
          scrollToSection(
            initialProgress.page,
            initialProgress.scrollPosition || 0,
            true
          );
        }
      }
    }
  }, [initialProgress, liveFollow, scrollMode, scrollToSection, zoom, fitMode]);

  const queueProgressSave = useCallback(
    (nextPage: number, nextZoom: number, nextFitMode: FitMode, total: number) => {
      const now = Date.now();
      lastLocalUpdateRef.current = now;
      debouncedSave({
        documentId: doc.id,
        page: nextPage,
        totalPages: total,
        scrollPosition: 0,
        zoom: nextZoom,
        fitMode: nextFitMode,
        updatedAt: now,
      });
    },
    [debouncedSave, doc.id]
  );

  // Flush pending progress on visibility change or unmount
  useEffect(() => {
    const onVisibility = () => {
      if (window.document.visibilityState === 'hidden') {
        flushSave();
      }
    };
    window.document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.document.removeEventListener('visibilitychange', onVisibility);
      flushSave();
    };
  }, [flushSave]);

  const userRef = useRef(user);
  userRef.current = user;
  const initialPageRef = useRef(initialProgress?.page || 1);
  initialPageRef.current = initialProgress?.page || 1;

  // Load PDF document from temporary local cache or authorized Google Drive proxy
  const loadDocument = useCallback(async () => {
    setErrorInfo(null);

    try {
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

      const cached = await getCachedPdfBytes(doc.driveFileId, doc.modifiedTime);
      let pdfBytes: Uint8Array;

      if (cached) {
        setStatus('loading');
        pdfBytes = cached;
      } else {
        const currentUser = userRef.current;
        if (
          (typeof navigator !== 'undefined' && !navigator.onLine) ||
          typeof currentUser.getIdToken !== 'function'
        ) {
          setStatus('error');
          setErrorInfo({
            message:
              'This PDF is not cached for offline reading yet. Connect to the internet to download it.',
          });
          return;
        }

        setStatus('checking');
        const access = await checkDriveFileAccess(currentUser, doc.driveFileId);
        if (!access.accessible) {
          setStatus('error');
          setErrorInfo({
            message:
              access.error || 'This PDF cannot be accessed in Google Drive.',
            code: access.code,
          });
          return;
        }

        setStatus('loading');
        const headers = await getDriveAuthHeadersForPdfJs(currentUser);
        const fileRes = await fetch(
          `/api/drive/file/${encodeURIComponent(doc.driveFileId)}`,
          { headers }
        );
        if (!fileRes.ok) {
          throw new Error(
            `Failed to fetch PDF from Google Drive (${fileRes.status})`
          );
        }
        const buffer = await fileRes.arrayBuffer();
        pdfBytes = new Uint8Array(buffer);
        await setCachedPdfBytes(doc.driveFileId, doc.modifiedTime, pdfBytes);
      }

      const loadingTask = pdfjsLib.getDocument({
        data: pdfBytes.slice(0),
      });

      const loadedDoc = await loadingTask.promise;
      const firstPage = await loadedDoc.getPage(1);
      const vp = firstPage.getViewport({ scale: 1 });
      setBaseSize({ width: vp.width, height: vp.height });

      setPdfDoc(loadedDoc);
      setNumPages(loadedDoc.numPages);
      const clampedPage = Math.min(
        Math.max(1, initialPageRef.current),
        loadedDoc.numPages
      );
      setPage(clampedPage);
      setPageInput(String(clampedPage));
      setStatus('ready');

      // Scroll to saved page & section once page slots mount
      if (clampedPage > 1 || initialOffsetRef.current > 0) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            scrollToSection(clampedPage, initialOffsetRef.current, false);
          });
        });
      }
    } catch (err) {
      setStatus('error');
      setErrorInfo({
        message:
          err instanceof Error ? err.message : 'Failed to load PDF document.',
      });
    }
  }, [doc.driveFileId, doc.modifiedTime]);

  useEffect(() => {
    let active = true;
    loadDocument();
    return () => {
      active = false;
      void active;
    };
  }, [doc.id, loadDocument]);

  useEffect(() => {
    return () => {
      pdfDoc?.destroy();
    };
  }, [pdfDoc]);

  const registerPageRef = useCallback(
    (pageNumber: number, el: HTMLDivElement | null) => {
      if (el) {
        pageRefs.current.set(pageNumber, el);
      } else {
        pageRefs.current.delete(pageNumber);
      }
    },
    []
  );

  // Compute effective scale
  let effectiveScale = zoom;
  const horizontalPadding = containerSize.width < 640 ? 20 : 64;
  if (fitMode === 'width') {
    const availWidth = Math.max(240, containerSize.width - horizontalPadding);
    effectiveScale = availWidth / baseSize.width;
  } else if (fitMode === 'page') {
    const availWidth = Math.max(240, containerSize.width - horizontalPadding);
    const availHeight = Math.max(240, containerSize.height - 48);
    effectiveScale = Math.min(
      availWidth / baseSize.width,
      availHeight / baseSize.height
    );
  }
  effectiveScaleRef.current = effectiveScale;

  const pageRef = useRef(page);
  pageRef.current = page;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const fitModeRef = useRef(fitMode);
  fitModeRef.current = fitMode;
  const queueProgressSaveRef = useRef(queueProgressSave);
  queueProgressSaveRef.current = queueProgressSave;

  // Observe visible pages in Scroll Mode without tearing down on scroll/zoom
  useEffect(() => {
    if (!scrollMode || status !== 'ready' || !containerRef.current || !numPages) {
      return;
    }

    const root = containerRef.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (programmaticScrollRef.current || zoomingLockRef.current) return;
        let bestPage: number | null = null;
        let bestRatio = 0;

        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            const num = Number(
              (entry.target as HTMLElement).dataset.pageNumber || 0
            );
            if (num > 0) {
              bestRatio = entry.intersectionRatio;
              bestPage = num;
            }
          }
        }

        if (bestPage !== null && bestPage !== pageRef.current) {
          setPage(bestPage);
          setPageInput(String(bestPage));
          queueProgressSaveRef.current(
            bestPage,
            zoomRef.current,
            fitModeRef.current,
            numPages
          );
        }
      },
      {
        root,
        threshold: [0.25, 0.5, 0.75],
      }
    );

    pageRefs.current.forEach((el) => observer.observe(el));

    const onScroll = () => {
      if (programmaticScrollRef.current || zoomingLockRef.current) return;
      queueProgressSaveRef.current(
        pageRef.current,
        zoomRef.current,
        fitModeRef.current,
        numPages
      );
    };
    root.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      observer.disconnect();
      root.removeEventListener('scroll', onScroll);
    };
  }, [scrollMode, status, numPages]);

  const goToPage = useCallback(
    (targetPage: number) => {
      if (!numPages) return;
      const clamped = Math.min(Math.max(1, targetPage), numPages);
      setPage(clamped);
      setPageInput(String(clamped));
      queueProgressSave(clamped, zoom, fitMode, numPages);

      if (scrollMode) {
        const el = pageRefs.current.get(clamped);
        if (el) {
          programmaticScrollRef.current = true;
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          setTimeout(() => {
            programmaticScrollRef.current = false;
          }, 500);
        }
      }
    },
    [fitMode, numPages, queueProgressSave, scrollMode, zoom]
  );

  const pendingAnchorRef = useRef<{
    pageNumber: number;
    offsetRatio: number;
  } | null>(null);

  const changeZoom = useCallback(
    (nextZoom: number, nextFitMode: FitMode = 'custom') => {
      const clamped = Math.min(Math.max(0.4, Number(nextZoom.toFixed(3))), 3.0);
      const container = containerRef.current;
      const activeEl = pageRefs.current.get(pageRef.current);
      if (container && activeEl && activeEl.offsetHeight > 0) {
        pendingAnchorRef.current = {
          pageNumber: pageRef.current,
          offsetRatio:
            (container.scrollTop +
              container.clientHeight / 2 -
              activeEl.offsetTop) /
            activeEl.offsetHeight,
        };
      }

      zoomingLockRef.current = true;
      if (zoomingTimerRef.current) clearTimeout(zoomingTimerRef.current);
      zoomingTimerRef.current = setTimeout(() => {
        zoomingLockRef.current = false;
      }, 450);

      setZoom(clamped);
      setFitMode(nextFitMode);

      if (numPages) {
        queueProgressSave(
          pageRef.current,
          Number(clamped.toFixed(2)),
          nextFitMode,
          numPages
        );
      }
    },
    [numPages, queueProgressSave]
  );

  const toggleFullscreen = useCallback(async () => {
    const container = containerRef.current;
    const activeEl = pageRefs.current.get(pageRef.current);
    if (container && activeEl && activeEl.offsetHeight > 0) {
      pendingAnchorRef.current = {
        pageNumber: pageRef.current,
        offsetRatio:
          (container.scrollTop +
            container.clientHeight / 2 -
            activeEl.offsetTop) /
          activeEl.offsetHeight,
      };
    }
    zoomingLockRef.current = true;
    if (zoomingTimerRef.current) clearTimeout(zoomingTimerRef.current);
    zoomingTimerRef.current = setTimeout(() => {
      zoomingLockRef.current = false;
    }, 550);

    const entering = !isFullscreen;
    setIsFullscreen(entering);
    setFullscreenToolbarVisible(!entering);

    try {
      if (entering) {
        if (!window.document.fullscreenElement && readerRootRef.current) {
          await readerRootRef.current.requestFullscreen();
        }
      } else if (window.document.fullscreenElement) {
        await window.document.exitFullscreen();
      }
    } catch {
      // Ignore if browser blocks Fullscreen API
    }
  }, [isFullscreen]);

  // Keep isFullscreen in sync if user presses Escape to exit browser fullscreen
  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(window.document.fullscreenElement);
      setIsFullscreen(active);
      setFullscreenToolbarVisible(!active);
    };
    window.document.addEventListener('fullscreenchange', onFsChange);
    return () =>
      window.document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Restore exact scroll position on the active page before browser paint
  useLayoutEffect(() => {
    const remoteTarget = pendingRemoteScrollRef.current;
    if (remoteTarget) {
      pendingRemoteScrollRef.current = null;
      scrollToSection(remoteTarget.page, remoteTarget.offset, true);
      return;
    }
    const anchor = pendingAnchorRef.current;
    if (anchor && containerRef.current) {
      pendingAnchorRef.current = null;
      const el = containerRef.current;
      const pageEl = pageRefs.current.get(anchor.pageNumber);
      if (pageEl) {
        el.scrollTop = Math.max(
          0,
          pageEl.offsetTop +
            anchor.offsetRatio * pageEl.offsetHeight -
            el.clientHeight / 2
        );
      }
    }
  }, [zoom, fitMode, isFullscreen, scrollToSection]);

  // Two-finger pinch-to-zoom (accumulates float deltas smoothly without rounding loss)
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1.15);
  const wheelTargetZoomRef = useRef<number | null>(null);
  const wheelResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchRafRef = useRef<number | null>(null);
  const changeZoomRef = useRef(changeZoom);
  changeZoomRef.current = changeZoom;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scheduleZoom = (nextZoom: number) => {
      if (pinchRafRef.current !== null) {
        cancelAnimationFrame(pinchRafRef.current);
      }
      pinchRafRef.current = requestAnimationFrame(() => {
        pinchRafRef.current = null;
        changeZoomRef.current(nextZoom, 'custom');
      });
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const current = wheelTargetZoomRef.current ?? effectiveScaleRef.current;
      const next = Math.min(
        Math.max(0.4, current * (1 - e.deltaY * 0.004)),
        3.0
      );
      wheelTargetZoomRef.current = next;
      if (wheelResetTimerRef.current) clearTimeout(wheelResetTimerRef.current);
      wheelResetTimerRef.current = setTimeout(() => {
        wheelTargetZoomRef.current = null;
      }, 250);
      scheduleZoom(next);
    };

    const getTouchDist = (touches: TouchList) => {
      const dx = touches[0].clientX - touches[1].clientX;
      const dy = touches[0].clientY - touches[1].clientY;
      return Math.hypot(dx, dy);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        zoomingLockRef.current = true;
        pinchStartDistRef.current = getTouchDist(e.touches);
        pinchStartZoomRef.current = effectiveScaleRef.current;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDistRef.current) {
        e.preventDefault();
        const dist = getTouchDist(e.touches);
        const ratio = dist / pinchStartDistRef.current;
        scheduleZoom(pinchStartZoomRef.current * ratio);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartDistRef.current = null;
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      if (pinchRafRef.current !== null) {
        cancelAnimationFrame(pinchRafRef.current);
      }
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  // Search text across PDF pages
  const runSearch = useCallback(async () => {
    const q = searchQuery.trim().toLowerCase();
    if (!pdfDoc || !q) {
      setSearchMatches([]);
      return;
    }
    setSearching(true);
    const matchedPages: number[] = [];
    for (let i = 1; i <= pdfDoc.numPages; i += 1) {
      const p = await pdfDoc.getPage(i);
      const content = await p.getTextContent();
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .toLowerCase();
      if (text.includes(q)) {
        matchedPages.push(i);
      }
    }
    setSearchMatches(matchedPages);
    setSearchIndex(0);
    setSearching(false);
    if (matchedPages.length > 0) {
      goToPage(matchedPages[0]);
    }
  }, [goToPage, pdfDoc, searchQuery]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'ArrowRight' || e.key === 'j') {
        e.preventDefault();
        goToPage(page + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'k') {
        e.preventDefault();
        goToPage(page - 1);
      } else if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        changeZoom(zoom + 0.15);
      } else if (e.key === '-') {
        e.preventDefault();
        changeZoom(zoom - 0.15);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key.toLowerCase() === 'b') {
        e.preventDefault();
        onAddBookmark(page, `Page ${page}`);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [changeZoom, goToPage, onAddBookmark, page, toggleFullscreen, zoom]);

  const handleDownload = async () => {
    const headers = await getDriveAuthHeadersForPdfJs(user);
    const res = await fetch(
      `/api/drive/file/${encodeURIComponent(doc.driveFileId)}?download=1`,
      { headers }
    );
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = doc.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pageBookmarks = bookmarks.filter((b) => b.page === page);
  const pageWidth = baseSize.width * effectiveScale;
  const pageHeight = baseSize.height * effectiveScale;

  return (
    <div
      ref={readerRootRef}
      className={`flex flex-col flex-1 min-h-0 bg-zinc-100 dark:bg-zinc-950 relative ${
        isFullscreen ? 'fixed inset-0 z-50' : ''
      }`}
    >
      {/* Top hover zone in fullscreen to reveal toolbar */}
      {isFullscreen && !fullscreenToolbarVisible && (
        <div
          onMouseEnter={() => setFullscreenToolbarVisible(true)}
          onClick={() => setFullscreenToolbarVisible(true)}
          className="fixed top-0 inset-x-0 h-5 z-30 cursor-pointer"
        />
      )}

      {/* Reader Toolbar (auto-hides in fullscreen; hover top or tap button to reveal) */}
      <div
        onMouseLeave={() => {
          if (isFullscreen && !searchOpen) {
            setFullscreenToolbarVisible(false);
          }
        }}
        className={`min-h-12 px-2 sm:px-3 py-1.5 bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 sm:gap-2 shrink-0 transition-all duration-200 ${
          isFullscreen
            ? `fixed top-0 inset-x-0 z-40 shadow-md ${
                fullscreenToolbarVisible
                  ? 'translate-y-0 opacity-100'
                  : '-translate-y-full opacity-0 pointer-events-none'
              }`
            : ''
        }`}
      >
        {/* Page Navigation */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => goToPage(page - 1)}
            title="Previous page (Left Arrow)"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = parseInt(pageInput, 10);
              if (!Number.isNaN(parsed)) goToPage(parsed);
            }}
            className="flex items-center gap-1 text-xs"
          >
            <input
              type="text"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              className="w-11 text-center py-1 rounded-md bg-zinc-100 dark:bg-zinc-800 border border-transparent focus:border-indigo-500 focus:outline-hidden"
            />
            <span className="text-zinc-500">/ {numPages || '—'}</span>
          </form>
          <button
            type="button"
            disabled={!numPages || page >= numPages}
            onClick={() => goToPage(page + 1)}
            title="Next page (Right Arrow)"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* Zoom, Fit & Scroll/Page Mode Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setScrollMode((v) => !v)}
            title={
              scrollMode
                ? 'Switch to single-page view'
                : 'Switch to continuous scroll'
            }
            className={`px-2 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
              scrollMode
                ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400'
                : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            {scrollMode ? (
              <>
                <ScrollText className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Scroll</span>
              </>
            ) : (
              <>
                <FileIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Page</span>
              </>
            )}
          </button>
          <div className="h-4 w-px bg-zinc-200 dark:bg-zinc-700 mx-1" />
          <button
            type="button"
            onClick={() => changeZoom(effectiveScaleRef.current - 0.15)}
            title="Zoom out (-)"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="text-xs w-12 text-center font-medium">
            {fitMode === 'width'
              ? 'Width'
              : fitMode === 'page'
                ? 'Page'
                : `${Math.round(zoom * 100)}%`}
          </span>
          <button
            type="button"
            onClick={() => changeZoom(effectiveScaleRef.current + 0.15)}
            title="Zoom in (+)"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => changeZoom(zoom, 'width')}
            title="Fit to width"
            className={`p-1.5 rounded-lg cursor-pointer ${
              fitMode === 'width'
                ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400'
                : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Columns2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => changeZoom(zoom, 'page')}
            title="Fit to page"
            className={`p-1.5 rounded-lg cursor-pointer ${
              fitMode === 'page'
                ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400'
                : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Scan className="h-4 w-4" />
          </button>
        </div>

        {/* Search, Bookmarks, Annotations, Fullscreen, Download */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            title="Search inside PDF (Ctrl+F)"
            className={`p-1.5 rounded-lg cursor-pointer ${
              searchOpen
                ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400'
                : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (pageBookmarks.length > 0) {
                onDeleteBookmark(pageBookmarks[0].id);
              } else {
                onAddBookmark(page, `Page ${page}`);
              }
            }}
            title="Toggle bookmark on this page (B)"
            className={`p-1.5 rounded-lg cursor-pointer ${
              pageBookmarks.length > 0
                ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/40'
                : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            <BookmarkIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setNoteType('highlight');
              setNoteModalOpen(true);
            }}
            title="Add highlight"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <Highlighter className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setNoteType('note');
              setNoteModalOpen(true);
            }}
            title="Add note"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <StickyNote className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleDownload}
            title="Download PDF"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <Download className="h-4 w-4" />
          </button>
          <a
            href={`https://drive.google.com/file/d/${encodeURIComponent(doc.driveFileId)}/view`}
            target="_blank"
            rel="noreferrer"
            title="Open original in Google Drive"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <ExternalLink className="h-4 w-4" />
          </a>
          <button
            type="button"
            onClick={toggleFullscreen}
            title="Toggle fullscreen (F)"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Search Bar */}
      {searchOpen && (
        <div className="px-4 py-2 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2 text-xs">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') runSearch();
            }}
            placeholder="Find text in PDF..."
            autoFocus
            className="w-64 px-3 py-1.5 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 focus:outline-hidden focus:border-indigo-500"
          />
          <button
            type="button"
            onClick={runSearch}
            disabled={searching}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-medium cursor-pointer"
          >
            {searching ? 'Searching...' : 'Find'}
          </button>
          {searchMatches.length > 0 && (
            <div className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300">
              <span>
                {searchIndex + 1} of {searchMatches.length} pages
              </span>
              <button
                type="button"
                onClick={() => {
                  const next = (searchIndex + 1) % searchMatches.length;
                  setSearchIndex(next);
                  goToPage(searchMatches[next]);
                }}
                className="px-2 py-1 rounded bg-zinc-200 dark:bg-zinc-800 cursor-pointer"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}

      {/* Reading Progress Bar */}
      {numPages > 0 && (
        <div className="h-0.5 bg-zinc-200 dark:bg-zinc-800 shrink-0 overflow-hidden">
          <div
            className="h-full w-full bg-indigo-600 origin-left transition-transform duration-200"
            style={{ transform: `scaleX(${Math.min(1, Math.max(0, page / numPages))})` }}
          />
        </div>
      )}

      {/* PDF Viewport */}
      <div
        ref={containerRef}
        onClick={() => {
          if (isFullscreen && !searchOpen) {
            setFullscreenToolbarVisible((v) => !v);
          }
        }}
        className="flex-1 min-h-0 overflow-auto p-1.5 sm:p-6 pb-[max(0.5rem,env(safe-area-inset-bottom))] touch-pan-x touch-pan-y overscroll-contain"
      >
        {status === 'checking' || status === 'loading' ? (
          <div className="py-24 flex flex-col items-center gap-3 text-zinc-500">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-500" />
            <p className="text-sm">
              {status === 'checking'
                ? 'Verifying Google Drive access...'
                : 'Loading PDF...'}
            </p>
          </div>
        ) : status === 'error' ? (
          <div className="my-16 max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 text-center space-y-4">
            <AlertTriangle className="h-9 w-9 text-amber-500 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-base font-semibold">Cannot Open PDF</h3>
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                {errorInfo?.message}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2">
              {errorInfo?.code === 'DRIVE_AUTH_REQUIRED' ||
              errorInfo?.code === 'PERMISSION_REVOKED' ? (
                <button
                  type="button"
                  onClick={async () => {
                    await onReconnectDrive();
                    loadDocument();
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" />
                  Reconnect Drive
                </button>
              ) : (
                <button
                  type="button"
                  onClick={loadDocument}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-medium cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" />
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={onRemoveDocument}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-sm font-medium cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                Remove from Workspace
              </button>
            </div>
          </div>
        ) : pdfDoc ? (
          <div
            ref={pagesContainerRef}
            className="w-fit mx-auto flex flex-col items-center gap-3 sm:gap-4 origin-top"
          >
            {scrollMode ? (
              Array.from({ length: numPages }, (_, idx) => {
                const pNum = idx + 1;
                return (
                  <PdfPageView
                    key={pNum}
                    pdfDoc={pdfDoc}
                    pageNumber={pNum}
                    isActivePage={pNum === page}
                    scale={effectiveScale}
                    shouldRender={Math.abs(pNum - page) <= 2}
                    width={pageWidth}
                    height={pageHeight}
                    annotations={annotationsByPage.get(pNum) ?? EMPTY_ANNOTATIONS}
                    onDeleteAnnotation={onDeleteAnnotation}
                    registerPageRef={registerPageRef}
                  />
                );
              })
            ) : (
              <PdfPageView
                key={page}
                pdfDoc={pdfDoc}
                pageNumber={page}
                isActivePage
                scale={effectiveScale}
                shouldRender
                width={pageWidth}
                height={pageHeight}
                annotations={annotationsByPage.get(page) ?? EMPTY_ANNOTATIONS}
                onDeleteAnnotation={onDeleteAnnotation}
              />
            )}
          </div>
        ) : null}
      </div>

      {/* Add Highlight / Note Modal */}
      {noteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 max-w-md w-full space-y-4 shadow-xl">
            <h3 className="text-base font-semibold">
              Add {noteType === 'highlight' ? 'Highlight' : 'Note'} on Page {page}
            </h3>
            <div className="space-y-3 text-sm">
              <input
                type="text"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Quoted text or heading (optional)"
                className="w-full px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 focus:outline-hidden"
              />
              <textarea
                value={noteComment}
                onChange={(e) => setNoteComment(e.target.value)}
                rows={3}
                placeholder="Your note..."
                className="w-full px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 focus:outline-hidden"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNoteModalOpen(false)}
                className="px-3 py-1.5 text-sm rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!noteText.trim() && !noteComment.trim()) return;
                  onAddAnnotation({
                    page,
                    type: noteType,
                    text: noteText.trim(),
                    note: noteComment.trim(),
                    color: noteType === 'highlight' ? '#FDE047' : '#6366F1',
                    rects: [{ x: 0.1, y: 0.1, width: 0.8, height: 0.04 }],
                  });
                  setNoteText('');
                  setNoteComment('');
                  setNoteModalOpen(false);
                }}
                className="px-4 py-1.5 text-sm font-medium rounded-xl bg-indigo-600 text-white cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
