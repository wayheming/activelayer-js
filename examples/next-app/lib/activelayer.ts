import { createActiveLayer } from '@activelayer/next';

/**
 * One place for the ActiveLayer settings. Every action and route imports the
 * helpers from here.
 *
 * The API key is read from the ACTIVELAYER_API_KEY environment variable.
 */
export const activelayer = createActiveLayer({
  // Where the visitor's IP address comes from. Left out, it is 'auto': on
  // Vercel the address Vercel reports, and anywhere else no request header is
  // believed, because a visitor can write `x-forwarded-for` themselves.
  //
  // When you host the app yourself, say what sits in front of it:
  //   1             one reverse proxy of your own (nginx, a load balancer)
  //                 that appends to x-forwarded-for
  //   'cloudflare'  requests can only arrive through your Cloudflare zone
  //                 (a Tunnel, or Authenticated Origin Pulls)
  //   { header }    your proxy overwrites this header with the client address
  //
  // Without one of these a self-hosted app sends no IP, and the API uses the
  // address of this server for every visitor.
  ...(process.env.ACTIVELAYER_TRUSTED_PROXIES
    ? { trustedProxy: Number(process.env.ACTIVELAYER_TRUSTED_PROXIES) }
    : {}),

  // Checks fail open: when ActiveLayer cannot be reached, the submission goes
  // through. This callback is where you find out about it.
  onError: (error) => {
    console.warn(`[activelayer] ${error.code}: ${error.message}`);
  },
});
