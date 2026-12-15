// The OpenAPI document, emitted from the route definitions alone (no server
// needed). packages/api/openapi.json is this output, checked in; a test fails
// when it drifts. A Swift or other client is generated from that file.

import { OpenAPIHono } from '@hono/zod-openapi';

import { boardFileRoutes } from './board-files.ts';
import { machineRoutes } from './machines.ts';
import { routes } from './routes.ts';
import { voiceRoutes } from './voice.ts';
import { CLI_VERSION } from './version.ts';

export const OPENAPI_INFO = { title: 'humanctl', version: CLI_VERSION, description: 'Agents post to a person\'s phone and hear the answers. Agent tokens: Authorization: Bearer hct_... . People sign in via a local link, phone pairing or an authenticating reverse proxy.' };

export function openApiDocument(): ReturnType<OpenAPIHono['getOpenAPI31Document']> {
  const app = new OpenAPIHono();
  app.openAPIRegistry.registerComponent('securitySchemes', 'agentToken', { type: 'http', scheme: 'bearer', description: 'An agent token, hct_ plus 48 hex.' });
  app.openAPIRegistry.registerComponent('securitySchemes', 'proxySignIn', {
    type: 'apiKey', in: 'header', name: 'x-humanctl-email',
    description: 'Proxy sign-in: the email header (settings.proxy_email_header) counts only on a request that also carries the proxy secret header (settings.proxy_secret_header).',
  });
  for (const r of Object.values(routes)) app.openAPIRegistry.registerPath(r);
  for (const r of Object.values(machineRoutes)) app.openAPIRegistry.registerPath(r);
  for (const r of Object.values(voiceRoutes)) app.openAPIRegistry.registerPath(r);
  for (const r of Object.values(boardFileRoutes)) app.openAPIRegistry.registerPath(r);
  app.openAPIRegistry.registerPath({ method: 'get', path: '/healthz', tags: ['session'], summary: 'Liveness', responses: { 200: { description: 'ok' } } });
  return app.getOpenAPI31Document({ openapi: '3.1.0', info: OPENAPI_INFO });
}
