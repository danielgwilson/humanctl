import { z } from '@hono/zod-openapi';

export const ANALYTICS_PATH = '/ph';

export const AnalyticsSettings = z.object({
  enabled: z.boolean(),
  key: z.string().nullable(),
  apiHost: z.literal(ANALYTICS_PATH),
  uiHost: z.string().nullable(),
}).openapi('AnalyticsSettings');
