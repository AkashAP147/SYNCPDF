import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SYNCPDF — Cross-Device Cloud PDF Workspace',
  description:
    'Synchronized multi-tab Google Drive PDF workspace across desktop and Android.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}
