// Supabase Edge Function (Deno): Server-Side Rate Limiting, Strict CORS & Auth Gate
// Deploy with: supabase functions deploy rate-limited-api
// Required secrets in Supabase dashboard (NEVER in VITE_* frontend env):
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, ALLOWED_ORIGINS

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type SensitiveRoute =
  | "auth-login"
  | "password-reset"
  | "admin-action"
  | "backup-upload"
  | "pos-transaction";

const ROUTE_LIMITS: Record<SensitiveRoute, { maxAttempts: number; windowSeconds: number }> = {
  "auth-login": { maxAttempts: 5, windowSeconds: 60 },
  "password-reset": { maxAttempts: 3, windowSeconds: 300 },
  "admin-action": { maxAttempts: 20, windowSeconds: 60 },
  "backup-upload": { maxAttempts: 3, windowSeconds: 300 },
  "pos-transaction": { maxAttempts: 60, windowSeconds: 60 },
};

const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB upload cap

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const allowedList = (Deno.env.get("ALLOWED_ORIGINS") ?? "http://localhost:5175")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  const allowOrigin = origin && allowedList.includes(origin) ? origin : allowedList[0];
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, x-client-info, apikey",
    Vary: "Origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req.headers.get("origin"));

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const contentLength = Number(req.headers.get("content-length") ?? "0");
  if (contentLength > MAX_BODY_BYTES) {
    return new Response(JSON.stringify({ error: "Payload exceeds 2 MB limit" }), {
      status: 413,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return new Response(JSON.stringify({ error: "Server configuration incomplete" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey);
  const clientIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

  const payload = (await req.json().catch(() => null)) as {
    route?: SensitiveRoute;
    data?: Record<string, unknown>;
  } | null;

  const route = payload?.route;
  if (!route || !(route in ROUTE_LIMITS)) {
    return new Response(JSON.stringify({ error: "Invalid operation route" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Protected routes require valid JWT & RBAC role lookup
  let actorId = clientIp;
  let actorRole: string | null = null;
  if (route !== "auth-login" && route !== "password-reset") {
    const authHeader = req.headers.get("authorization") ?? "";
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    actorId = userData.user.id;
    const { data: profile } = await serviceClient
      .from("profiles")
      .select("role")
      .eq("id", actorId)
      .single();
    actorRole = profile?.role ?? null;

    if (
      (route === "admin-action" || route === "backup-upload") &&
      actorRole !== "Admin"
    ) {
      await serviceClient.from("audit_logs").insert({
        action: "AUTHZ_DENIED",
        detail: `Edge Function blocked ${route} for role ${actorRole ?? "none"}`,
        user_name: userData.user.email ?? actorId,
        role: actorRole ?? "Unknown",
      });
      return new Response(JSON.stringify({ error: "Admin permission required" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  // Real server-side atomic sliding-window rate limit check in PostgreSQL
  const rule = ROUTE_LIMITS[route];
  const bucketKey = `${route}:${actorId}:${clientIp}`;
  const { data: allowed, error: rlErr } = await serviceClient.rpc("check_rate_limit", {
    p_bucket_key: bucketKey,
    p_max_attempts: rule.maxAttempts,
    p_window_seconds: rule.windowSeconds,
  });

  if (rlErr || allowed !== true) {
    return new Response(
      JSON.stringify({
        error: "Rate limit exceeded. Please wait before retrying.",
        retryAfterSeconds: rule.windowSeconds,
      }),
      {
        status: 429,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
          "Retry-After": String(rule.windowSeconds),
        },
      }
    );
  }

  return new Response(
    JSON.stringify({ ok: true, route, role: actorRole }),
    {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    }
  );
});
