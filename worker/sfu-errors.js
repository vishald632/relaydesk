// Only public, known error codes and fixed operation names may leave this module.
// Provider descriptions may contain SDP or credentials and are never forwarded.
const codes = new Set([
  "invalid_session_description", "session_error", "decoding_error", "invalid_params",
  "payload_too_large", "retryable_transient_error", "temporarily_unavailable_error",
  "transport_unavailable_error", "backend_error", "internal_error", "close_track_error",
  "request_timeout", "network_error", "invalid_response", "http_error",
]);

export function describeSfuFailure(pathname, status, rawCode) {
  const operation = ["sessions/new", "tracks/new", "renegotiate", "tracks/close"]
    .find((name) => pathname.endsWith("/" + name)) || "unknown";
  const code = codes.has(rawCode) ? rawCode : "http_error";
  const credentials = status === 401 || status === 403;
  const retryable = !credentials && (
    ["retryable_transient_error", "temporarily_unavailable_error", "transport_unavailable_error", "request_timeout", "network_error"].includes(code)
    || (code === "session_error" && status === 410)
    || (code === "http_error" && (status === 429 || status >= 500))
  );
  let message = "Cloudflare could not complete the video connection. Save diagnostics for this attempt.";
  if (credentials) message = "Cloudflare rejected the SFU credentials. Check the App ID and app token in Cloudflare Worker settings.";
  else if (code === "invalid_session_description") message = "Cloudflare rejected the video negotiation answer. Save diagnostics and use the browser viewer while this compatibility issue is investigated.";
  else if (code === "session_error" && status === 410) message = "The Cloudflare receiving session expired. A new receiving connection is required.";
  else if (retryable) message = "The video connection encountered a temporary Cloudflare or network failure.";
  return { message: `${message} (${operation}: ${code}, HTTP ${status || "unavailable"})`, sfu: { operation, status, code, retryable } };
}
