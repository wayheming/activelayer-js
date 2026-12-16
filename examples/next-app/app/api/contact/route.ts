import { activelayer } from '@/lib/activelayer';

/**
 * POST /api/contact
 *
 * Accepts a form post or a JSON body. Spam is answered with a 422 before this
 * handler runs; the third argument holds the result of the check.
 *
 * A request that repeats one of the checked fields (two `message` values,
 * say) is answered with the same 422: the check refuses it, so the values
 * read below are the ones that were checked.
 *
 *   curl -X POST localhost:3000/api/contact \
 *     -H 'content-type: application/json' \
 *     -d '{"email":"jane@example.com","message":"Hello"}'
 */
export const POST = activelayer.withActiveLayer(
  async (request, _context, check) => {
    const type = request.headers.get('content-type') ?? '';
    const data: Record<string, unknown> = type.includes('application/json')
      ? await request.json()
      : Object.fromEntries(await request.formData());

    console.info(`[api/contact] message from ${String(data.email)}`);
    return Response.json({ ok: true, detectionId: check?.detectionId ?? null });
  },
  {
    fields: { name: 'name', email: 'email', message: 'message' },
    type: 'form',
    formId: 'api-contact',
  },
);
