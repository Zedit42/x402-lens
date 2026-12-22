/**
 * A fetch that answers by URL, counts its calls and refuses surprises.
 *
 * Same discipline as the probes' mock transport: no single fixed answer, a
 * per-URL handler, and an unexpected request throws instead of quietly
 * returning an empty response — so a test that expects "no network call" fails
 * loudly when one happens.
 */

import type { FetchLike } from "../../src/horizon.js";

/** One recorded call. */
export interface Call {
  url: string;
}

/** A fetch double, with the calls it received. */
export interface MockFetch {
  fetch: FetchLike;
  calls: Call[];
}

/** A JSON response with a status. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Builds a fetch that dispatches on the URL.
 *
 * @param handler - Returns the Response for a URL, or undefined to refuse it.
 */
export function mockFetch(handler: (url: string) => Response | undefined): MockFetch {
  const calls: Call[] = [];
  const fetch: FetchLike = (url) => {
    calls.push({ url });
    const response = handler(url);
    if (response === undefined) {
      // A refusal, not an empty answer: a test that expects "no request" fails
      // loudly when one happens.
      return Promise.reject(new Error(`unexpected request: ${url}`));
    }
    return Promise.resolve(response);
  };
  return { fetch, calls };
}
