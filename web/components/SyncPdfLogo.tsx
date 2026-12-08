import React from 'react';

export function SyncPdfLogo({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="syncpdf-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4f46e5" />
          <stop offset="100%" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#syncpdf-bg)" />
      <path
        d="M18 14h18l10 10v24a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z"
        fill="#ffffff"
      />
      <path d="M36 14v8a2 2 0 0 0 2 2h8z" fill="#c7d2fe" />
      <path
        d="M24 34a8 8 0 0 1 13.5-5.7l-2.1 2.1H41v-5.6l-1.9 1.9A10.5 10.5 0 0 0 21.5 34H24z"
        fill="#4f46e5"
      />
      <path
        d="M40 36a8 8 0 0 1-13.5 5.7l2.1-2.1H23v5.6l1.9-1.9A10.5 10.5 0 0 0 42.5 36H40z"
        fill="#7c3aed"
      />
    </svg>
  );
}
