import { PostHog } from "posthog-node";
import { z } from "zod";
import { pages, siteEvents } from "@/lib/site-events";

const schema = z.discriminatedUnion("source", [
  z.strictObject({ source: z.literal("site"), event: z.enum(siteEvents), id: z.uuidv4(), path: z.enum(pages) }),
  z.strictObject({
    source: z.literal("package"), id: z.uuidv4(),
    event: z.enum(["package_installed", "start_requested", "demo_completed"]),
    version: z.string().regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/),
    platform: z.enum(["darwin", "linux", "win32", "other"]),
    node: z.int().min(1).max(999),
  }),
]);

let client: PostHog | undefined;

// This is a fixed event vocabulary, not a proxy to arbitrary PostHog paths.
// Construct all properties here. Never pass on the request headers or IP.
export async function POST(request: Request) {
  const { headers } = request;
  if (headers.get("dnt") === "1" || headers.get("sec-gpc") === "1") return new Response(null, { status: 204 });
  if (headers.get("content-type") !== "application/json" || Number(headers.get("content-length")) > 512) {
    return new Response(null, { status: 400 });
  }
  const body = await request.text();
  if (body.length > 512) return new Response(null, { status: 413 });
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400 });
  }
  const result = schema.safeParse(payload);
  if (!result.success) return new Response(null, { status: 400 });

  const token = process.env.POSTHOG_PROJECT_TOKEN;
  if (!token?.startsWith("phc_")) return new Response(null, { status: 503 });
  const data = result.data;
  const properties = data.source === "site"
    ? { $host: "humanctl.com", $pathname: data.path, $current_url: "https://humanctl.com" + data.path, $session_id: data.id }
    : { version: data.version, platform: data.platform, node: data.node };
  try {
    client ??= new PostHog(token, {
      host: "https://us.i.posthog.com", disableGeoip: true, requestTimeout: 2500, fetchRetryCount: 0,
    });
    await client.captureImmediate({
      event: data.event,
      distinctId: data.source + "-" + data.id,
      options: { process_person_profile: false },
      properties: { ...properties, surface: data.source, ...(process.env.HUMANCTL_METRICS_TEST === "1" && { synthetic: true }) },
    });
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 502 });
  }
}
