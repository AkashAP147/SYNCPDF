'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Annotation } from '@/types/workspace';

type PdfDocumentProxy = import('pdfjs-dist').PDFDocumentProxy;

interface PdfPageViewProps {
  pdfDoc: PdfDocumentProxy;
  pageNumber: number;
  isActivePage: boolean;
  scale: number;
  shouldRender: boolean;
  width: number;
  height: number;
  annotations: Annotation[];
  onDeleteAnnotation: (annotationId: string) => void;
  registerPageRef?: (pageNumber: number, el: HTMLDivElement | null) => void;
}

export const PdfPageView = React.memo(function PdfPageView({
  pdfDoc,
  pageNumber,
  isActivePage,
  scale,
  shouldRender,
  width,
  height,
  annotations,
  onDeleteAnnotation,
  registerPageRef,
}: PdfPageViewProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const scaleWrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const textLayerTaskRef = useRef<{ cancel: () => void } | null>(null);
  const lastRenderedDocRef = useRef<PdfDocumentProxy | null>(null);
  const [renderedScale, setRenderedScale] = useState<number>(0);
  const [pageBaseSize, setPageBaseSize] = useState<{
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    registerPageRef?.(pageNumber, wrapperRef.current);
    return () => registerPageRef?.(pageNumber, null);
  }, [pageNumber, registerPageRef]);

  // Double-buffered offscreen rendering: keeps the existing canvas visible while
  // the new resolution renders offscreen, then swaps in one synchronous frame (zero blink).
  useEffect(() => {
    if (!shouldRender) {
      lastRenderedDocRef.current = null;
      if (renderedScale !== 0) {
        setRenderedScale(0);
      }
      return;
    }
    if (lastRenderedDocRef.current === pdfDoc && renderedScale === scale) {
      return;
    }
    let cancelled = false;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const delay =
      renderedScale === 0
        ? isActivePage
          ? 0
          : 70
        : renderedScale === scale
          ? 0
          : isActivePage
            ? 120
            : 320;
    const timer = setTimeout(() => {
      const render = async () => {
        const visibleCanvas = canvasRef.current;
        if (
          !visibleCanvas ||
          cancelled ||
          (pdfDoc as { destroyed?: boolean }).destroyed
        ) {
          return;
        }

        renderTaskRef.current?.cancel();
        textLayerTaskRef.current?.cancel();

        let pdfPage: import('pdfjs-dist').PDFPageProxy;
        try {
          pdfPage = await pdfDoc.getPage(pageNumber);
        } catch {
          return;
        }
        if (cancelled) return;

        const baseVp = pdfPage.getViewport({ scale: 1 });
        setPageBaseSize((prev) =>
          prev && prev.width === baseVp.width && prev.height === baseVp.height
            ? prev
            : { width: baseVp.width, height: baseVp.height }
        );

        const outputScale = Math.min(window.devicePixelRatio || 1, 1.5);
        const viewport = pdfPage.getViewport({ scale });

        const offscreen = document.createElement('canvas');
        offscreen.width = Math.floor(viewport.width * outputScale);
        offscreen.height = Math.floor(viewport.height * outputScale);
        const offCtx = offscreen.getContext('2d');
        if (!offCtx) return;

        const transform =
          outputScale !== 1
            ? [outputScale, 0, 0, outputScale, 0, 0]
            : undefined;

        const task = pdfPage.render({
          canvasContext: offCtx,
          viewport,
          transform,
        });
        renderTaskRef.current = task;

        try {
          await task.promise;
        } catch (err) {
          if (
            (err as { name?: string })?.name !== 'RenderingCancelledException'
          ) {
            console.error('Render error:', err);
          }
          return;
        }

        if (cancelled) return;

        // Swap offscreen bitmap and reset CSS scale synchronously in one tick
        const visCtx = visibleCanvas.getContext('2d');
        if (visCtx) {
          visibleCanvas.width = offscreen.width;
          visibleCanvas.height = offscreen.height;
          visibleCanvas.style.width = `${Math.floor(viewport.width)}px`;
          visibleCanvas.style.height = `${Math.floor(viewport.height)}px`;
          visCtx.drawImage(offscreen, 0, 0);
        }
        if (scaleWrapperRef.current) {
          scaleWrapperRef.current.style.transform = '';
          scaleWrapperRef.current.style.willChange = '';
        }
        lastRenderedDocRef.current = pdfDoc;
        setRenderedScale(scale);

        const textLayerEl = textLayerRef.current;
        if (textLayerEl) {
          idleTimer = setTimeout(async () => {
            if (cancelled) return;
            textLayerEl.innerHTML = '';
            textLayerEl.style.width = `${Math.floor(viewport.width)}px`;
            textLayerEl.style.height = `${Math.floor(viewport.height)}px`;
            textLayerEl.style.setProperty('--scale-factor', String(scale));
            textLayerEl.style.setProperty('--total-scale-factor', String(scale));

            try {
              const pdfjsLib = await import('pdfjs-dist');
              const textLayer = new pdfjsLib.TextLayer({
                textContentSource: pdfPage.streamTextContent(),
                container: textLayerEl,
                viewport,
              });
              textLayerTaskRef.current = textLayer;
              await textLayer.render();
              if (!cancelled) {
                const endOfContent = document.createElement('div');
                endOfContent.className = 'endOfContent';
                textLayerEl.appendChild(endOfContent);
              }
            } catch (err) {
              if ((err as { name?: string })?.name !== 'AbortException') {
                console.error('TextLayer render error:', err);
              }
            }
          }, isActivePage ? 120 : 350);
        }
      };

      render();
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (idleTimer) clearTimeout(idleTimer);
      renderTaskRef.current?.cancel();
      textLayerTaskRef.current?.cancel();
    };
  }, [pdfDoc, pageNumber, scale, shouldRender]);

  // Smooth GPU-composited CSS scale ratio between drawn canvas and target zoom
  const cssScale = renderedScale > 0 ? scale / renderedScale : 1;
  const boxWidth = pageBaseSize ? pageBaseSize.width * scale : width;
  const boxHeight = pageBaseSize ? pageBaseSize.height * scale : height;

  return (
    <div
      ref={wrapperRef}
      data-page-number={pageNumber}
      style={{
        width: `${Math.floor(boxWidth)}px`,
        height: `${Math.floor(boxHeight)}px`,
      }}
      className="relative shadow-xl rounded-sm overflow-hidden bg-white shrink-0"
    >
      {shouldRender ? (
        <div
          ref={scaleWrapperRef}
          style={{
            transform: cssScale !== 1 ? `scale(${cssScale})` : undefined,
            transformOrigin: '0 0',
            willChange: cssScale !== 1 ? 'transform' : undefined,
          }}
        >
          <canvas ref={canvasRef} className="block select-none" />
          <div
            ref={textLayerRef}
            className="textLayer"
            onPointerDown={() => {
              const el = textLayerRef.current;
              if (!el) return;
              el.classList.add('selecting');
              const clearSelecting = () => {
                el.classList.remove('selecting');
                window.removeEventListener('pointerup', clearSelecting);
                window.removeEventListener('pointercancel', clearSelecting);
              };
              window.addEventListener('pointerup', clearSelecting, { once: true });
              window.addEventListener('pointercancel', clearSelecting, { once: true });
            }}
          />
        </div>
      ) : (
        <div className="w-full h-full flex items-center justify-center text-xs text-zinc-400 select-none">
          Page {pageNumber}
        </div>
      )}

      {annotations.length > 0 && (
        <div className="absolute top-3 right-3 z-10 flex flex-col gap-1.5 max-w-xs">
          {annotations.map((ann) => (
            <div
              key={ann.id}
              className={`rounded-lg px-3 py-2 text-xs shadow-md border backdrop-blur-xs flex items-start gap-2 ${
                ann.type === 'highlight'
                  ? 'bg-amber-100/95 border-amber-300 text-amber-950'
                  : 'bg-indigo-50/95 border-indigo-200 text-indigo-950'
              }`}
            >
              <div className="flex-1 min-w-0">
                {ann.text && (
                  <p className="font-medium truncate">
                    &ldquo;{ann.text}&rdquo;
                  </p>
                )}
                {ann.note && <p className="opacity-85 mt-0.5">{ann.note}</p>}
              </div>
              <button
                type="button"
                onClick={() => onDeleteAnnotation(ann.id)}
                className="opacity-60 hover:opacity-100 cursor-pointer"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
