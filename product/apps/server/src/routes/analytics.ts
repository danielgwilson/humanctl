// Older clients can check this route. There is no telemetry endpoint.
import { ANALYTICS_PATH, routes } from '@humanctl/api';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv } from '../context.ts';

export function analyticsRoutes(app: OpenAPIHono<AppEnv>): void {
  app.openapi(routes.analytics, (c) => {
    const d = can(c.get('actor'), 'analytics');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    return c.json({ enabled: false, key: null, apiHost: ANALYTICS_PATH, uiHost: null }, 200);
  });
  app.all(`${ANALYTICS_PATH}/*`, (c) => c.notFound());
}
