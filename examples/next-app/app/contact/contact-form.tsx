'use client';

import { ActiveLayerSignals } from '@activelayer/next/client';
import { useActionState } from 'react';
import { sendMessage, type ContactState } from './actions';

const initialState: ContactState = { status: 'idle' };

export function ContactForm() {
  const [state, action, pending] = useActionState(sendMessage, initialState);

  if (state.status === 'sent') {
    return <p role="status">Thank you. Your message has been sent.</p>;
  }

  return (
    <form action={action}>
      <label>
        Name
        <input name="name" autoComplete="name" />
      </label>
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Message
        <textarea name="message" rows={5} required />
      </label>

      {/* Renders the three signal fields and fills them in. Nothing is visible. */}
      <ActiveLayerSignals />

      {state.status === 'error' ? <p role="alert">{state.message}</p> : null}
      <button type="submit" disabled={pending}>
        {pending ? 'Sending...' : 'Send message'}
      </button>
    </form>
  );
}
