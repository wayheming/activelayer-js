'use server';

import { activelayer } from '@/lib/activelayer';

export type ContactState =
  { status: 'idle' } | { status: 'sent' } | { status: 'error'; message: string };

export async function sendMessage(
  _previous: ContactState,
  formData: FormData,
): Promise<ContactState> {
  const email = String(formData.get('email') ?? '').trim();
  const message = String(formData.get('message') ?? '').trim();

  // Validate first: there is no point in checking a submission you reject anyway.
  if (!email.includes('@') || message === '') {
    return { status: 'error', message: 'Please enter your email address and a message.' };
  }

  // The IP address and user agent are read from the request headers.
  const result = await activelayer.checkSubmission(formData, {
    fields: { name: 'name', email: 'email', message: 'message' },
    type: 'form',
    formId: 'contact',
    formName: 'Contact form',
    // The form renders <ActiveLayerSignals />, so the signal fields must be there.
    expectSignals: true,
  });

  if (result.isSpam) {
    // Keep the message vague, and keep the detection id so a wrong verdict can be reported:
    // activelayer.client.feedback({ detectionId: result.detectionId, isSpam: false })
    console.info(`[contact] rejected as spam (${result.detectionId})`);
    return { status: 'error', message: 'Your message could not be sent. Please try again later.' };
  }

  // Not spam: deliver the message (send an email, store it, ...).
  console.info(`[contact] message from ${email}`);
  return { status: 'sent' };
}
