// What kind of failure an error is, as one of usage's fixed reasons (shared/usage.ts, FAILURE_REASONS), for
// feature_failed. Worked out from the error's type and, on this computer only, its message: the message itself is
// never sent. 'other' is what fits none of them; when one keeps coming up in GA, find out what it is (Copy
// diagnostics) and give it a reason of its own here (docs/usage-events.md, "Failure reasons").
import { ERROR_KINDS, type ErrorKind } from '../../shared/protocol';
import { recordUnexpected } from './problemLog';
import type { FailureReason, UsageFeature } from './usage';
import { emitUsage } from './usageClient';

const GOOGLE_REASONS: Record<ErrorKind, FailureReason> = {
  NO_PHOTOS_TAB: 'photos_closed',
  SESSION: 'signed_out',
  RATE_LIMIT: 'rate_limit',
  TRANSIENT: 'network',
  RPC_ERROR: 'google_error',
  PROTOCOL: 'google_changed',
  PREVIEW_UNAVAILABLE: 'preview_unavailable',
  BAD_REQUEST: 'google_changed',
};

/** What Google Photos' page script said went wrong (shared/protocol.ts' ErrorKind). */
export function googleFailureReason(error: { kind: ErrorKind; maybeGoogleChange?: boolean }): FailureReason {
  return error.kind === 'SESSION' && error.maybeGoogleChange ? 'unclear_sign_in' : GOOGLE_REASONS[error.kind];
}

/** The names IndexedDB gives its own failures (besides QuotaExceededError, which is storage_full). */
const STORAGE_ERRORS = new Set(['TransactionInactiveError', 'VersionError', 'ReadOnlyError', 'ConstraintError', 'DataError', 'DataCloneError', 'InvalidStateError', 'UnknownError', 'NotFoundError']);
/** JavaScript's own errors: a mistake in Photo Cleaner's code, or in a library it uses. */
const CODE_ERRORS = new Set(['TypeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError']);

function isGoogleError(error: object): error is { kind: ErrorKind; maybeGoogleChange?: boolean } {
  return 'kind' in error && (ERROR_KINDS as readonly unknown[]).includes(error.kind);
}

/**
 * An error stopped [feature]: usage gets its fixed reason, and the problem log (Copy diagnostics) its scrubbed
 * message and stack, as [where] ("clutter: sorting"), so the developer can find out what it was.
 */
export function reportFailure(feature: UsageFeature, where: string, error: unknown): void {
  emitUsage({ name: 'feature_failed', params: { feature, reason: failureReason(error) } });
  recordUnexpected(where, error);
}

/** The fixed reason for an error that stopped a feature. */
export function failureReason(error: unknown): FailureReason {
  if (typeof error !== 'object' || error === null) return 'other';
  if (isGoogleError(error)) return googleFailureReason(error);
  if (!(error instanceof Error) && !(typeof DOMException !== 'undefined' && error instanceof DOMException)) return 'other';
  return reasonOf(error.name, error.message);
}

/** The fixed reason for an error another page reported as "<name>: <message>" (engine/guard.ts). */
export function reportedFailureReason(report: string): FailureReason {
  const match = /^([A-Za-z]+): ([\s\S]*)$/.exec(report);
  return match ? reasonOf(match[1], match[2]) : 'other';
}

function reasonOf(name: string, message: string): FailureReason {
  // Chrome's own messages when the extension was updated or reloaded under a page, or the page it talks to has gone.
  if (/Extension context invalidated/i.test(message)) return 'extension_updated';
  if (/Could not establish connection|Receiving end does not exist|message port closed/i.test(message)) return 'messaging';
  if (name === 'QuotaExceededError' || /quota/i.test(message)) return 'storage_full';
  if (STORAGE_ERRORS.has(name) || /IndexedDB|IDBDatabase|database|object store|transaction/i.test(message)) return 'storage';
  if (/out of memory|allocation failed|Array buffer allocation/i.test(message)) return 'out_of_memory';
  if (name === 'TimeoutError' || /timed out|timeout/i.test(message)) return 'timeout';
  if (/Failed to fetch|NetworkError|network error|ERR_INTERNET|ERR_NETWORK/i.test(message)) return 'network';
  if (/WebGPU|GPUDevice|GPU device|adapter|onnx|ort-wasm|wasm/i.test(message)) return 'model';
  if (name === 'AbortError') return 'aborted';
  // "Maximum call stack size exceeded", "Invalid array length", "Invalid string length": more than JavaScript can hold.
  if (name === 'RangeError') return 'too_big';
  if (CODE_ERRORS.has(name)) return 'code_error';
  // A plain Error: one of Photo Cleaner's own checks (or the shared rules') refusing the data it was given, as the
  // sharpness check did when the Clutter tab gave it no quality (2026-12-10).
  if (name === 'Error' || name === 'PlainError') return 'check_failed';
  return 'other';
}
