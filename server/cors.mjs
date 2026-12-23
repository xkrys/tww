const allowedOrigins = new Set([
  "https://xkrys.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
]);

const allowedHeaders = "authorization, apikey, content-type, x-client-info";
const allowedMethods = "POST, OPTIONS";

export function isAllowedOrigin(origin) {
  return !origin || allowedOrigins.has(origin);
}

function corsHeaders(origin) {
  const headers = new Headers({
    "Access-Control-Allow-Headers": allowedHeaders,
    "Access-Control-Allow-Methods": allowedMethods,
    "Vary": "Origin",
  });
  if (origin && allowedOrigins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

export function jsonResponse(body, status, origin) {
  const headers = corsHeaders(origin);
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify(body), { status, headers });
}

export function preflightResponse(origin) {
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}
