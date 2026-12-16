import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'ActiveLayer + Next.js example',
  description: 'A contact form and a sign-up form protected by ActiveLayer.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav>
          <Link href="/">Home</Link>
          <Link href="/contact">Contact form</Link>
          <Link href="/signup">Sign-up form</Link>
        </nav>
        <main>{children}</main>
      </body>
    </html>
  );
}
