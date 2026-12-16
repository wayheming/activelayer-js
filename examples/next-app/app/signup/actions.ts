'use server';

import { z } from 'zod';
import { activelayer } from '@/lib/activelayer';

export type SignupState =
  { status: 'idle' } | { status: 'created' } | { status: 'error'; errors: string[] };

const fields = z.object({
  name: z.string().trim().min(1, 'Please enter your name.'),
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(8, 'Use at least 8 characters for your password.'),
});

export async function signUp(_previous: SignupState, formData: FormData): Promise<SignupState> {
  // Validate first, then check: only data that passed the schema is sent to
  // ActiveLayer. The raw form data is passed along for the signal fields,
  // which Zod drops because they are not part of the schema.
  const parsed = await activelayer.safeParseNotSpam(fields, Object.fromEntries(formData), {
    type: 'user_registration',
    // Only these two are sent. The password never leaves your server.
    fields: { name: 'name', email: 'email', message: false },
    formId: 'signup',
    formData,
    expectSignals: true,
    message: 'We could not create your account. Please try again later.',
  });

  if (!parsed.success) {
    return {
      status: 'error',
      errors: parsed.spam ? [parsed.message] : parsed.error.issues.map((issue) => issue.message),
    };
  }

  // Valid and not spam: create the account.
  console.info(`[signup] account for ${parsed.data.email}`);
  return { status: 'created' };
}
