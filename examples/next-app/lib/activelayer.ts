import { createActiveLayer } from '@activelayer/next';

/**
 * One place for the ActiveLayer settings. Every action and route imports the
 * helpers from here.
 *
 * The API key is read from the ACTIVELAYER_API_KEY environment variable.
 */
export const activelayer = createActiveLayer({
  // Say what sits in front of the app, so the visitor's IP address is read
  // from the right header. A wrong client IP is the most likely cause of
  // false positives.
  //   'vercel'      the app runs on Vercel
  //   'cloudflare'  every request comes through Cloudflare
  //   1             one reverse proxy of your own (nginx, a load balancer)
  //   'none'        no proxy at all
  trustedProxy: process.env.VERCEL ? 'vercel' : 'auto',

  // Checks fail open: when ActiveLayer cannot be reached, the submission goes
  // through. This callback is where you find out about it.
  onError: (error) => {
    console.warn(`[activelayer] ${error.code}: ${error.message}`);
  },
});
