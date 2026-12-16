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
  // The schema is completed here because notSpam() needs the raw form data:
  // Zod drops the signal fields, which are not part of the schema.
  const schema = fields.superRefine(
    activelayer.notSpam({
      type: 'user_registration',
      // Only these two are sent. The password never leaves your server.
      fields: { name: 'name', email: 'email', message: false },
      formId: 'signup',
      formData,
      expectSignals: true,
      message: 'We could not create your account. Please try again later.',
    }),
  );

  // The spam check is asynchronous, so use safeParseAsync().
  const parsed = await schema.safeParseAsync(Object.fromEntries(formData));

  if (!parsed.success) {
    return { status: 'error', errors: parsed.error.issues.map((issue) => issue.message) };
  }

  // Valid and not spam: create the account.
  console.info(`[signup] account for ${parsed.data.email}`);
  return { status: 'created' };
}
