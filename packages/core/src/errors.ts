export type ActiveLayerErrorCode =
  /** No API key was configured. */
  | 'missing_api_key'
  /** The API did not answer within the timeout. */
  | 'timeout'
  /** The request could not be sent or the connection failed. */
  | 'network'
  /** The API answered with a non-2xx status. See `status`. */
  | 'http'
  /** The API answered 2xx, but the body was not the expected JSON. */
  | 'invalid_response'
  /** The call was made with arguments the client cannot send. */
  | 'invalid_request'
  /**
   * A checked field was submitted more than once, or as a list or object
   * instead of a single value. The submission is rejected without asking the
   * API: the check could not know which of the values your code goes on to use.
   */
  | 'invalid_field';

export interface ActiveLayerErrorOptions {
  status?: number;
  body?: unknown;
  cause?: unknown;
}

/** Every failure of an API call is reported as an `ActiveLayerError`. */
export class ActiveLayerError extends Error {
  readonly code: ActiveLayerErrorCode;
  /** HTTP status, when the API answered. */
  readonly status?: number;
  /** Parsed response body, when the API answered with one. */
  readonly body?: unknown;

  constructor(code: ActiveLayerErrorCode, message: string, options: ActiveLayerErrorOptions = {}) {
    super(message);
    this.name = 'ActiveLayerError';
    this.code = code;
    if (options.status !== undefined) {
      this.status = options.status;
    }
    if (options.body !== undefined) {
      this.body = options.body;
    }
    if (options.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}
