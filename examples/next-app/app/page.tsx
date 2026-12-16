import Link from 'next/link';

export default function HomePage() {
  return (
    <>
      <h1>ActiveLayer + Next.js</h1>
      <p>Two forms, both checked on the server before anything happens with the submission.</p>
      <ul>
        <li>
          <Link href="/contact">Contact form</Link>: a Server Action that calls{' '}
          <code>checkSubmission()</code>.
        </li>
        <li>
          <Link href="/signup">Sign-up form</Link>: a Zod schema with the <code>notSpam()</code>{' '}
          refinement.
        </li>
        <li>
          <code>POST /api/contact</code>: a Route Handler wrapped in <code>withActiveLayer()</code>.
        </li>
      </ul>
    </>
  );
}
