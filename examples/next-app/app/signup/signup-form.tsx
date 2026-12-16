'use client';

import { ActiveLayerSignals } from '@activelayer/next/client';
import { useActionState } from 'react';
import { signUp, type SignupState } from './actions';

const initialState: SignupState = { status: 'idle' };

export function SignupForm() {
  const [state, action, pending] = useActionState(signUp, initialState);

  if (state.status === 'created') {
    return <p role="status">Your account has been created.</p>;
  }

  return (
    <form action={action}>
      <label>
        Name
        <input name="name" autoComplete="name" required />
      </label>
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="new-password" required minLength={8} />
      </label>

      <ActiveLayerSignals />

      {state.status === 'error' ? (
        <ul role="alert">
          {state.errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : null}
      <button type="submit" disabled={pending}>
        {pending ? 'Creating account...' : 'Sign up'}
      </button>
    </form>
  );
}
