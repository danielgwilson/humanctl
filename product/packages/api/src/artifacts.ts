// A post references uploaded pictures and pages by artifact ID. Read an
// attachment through /api/files/<host>/<workspace>/<artifact>.

import { z } from '@hono/zod-openapi';

import { Host, SafeName, Workspace } from './common.ts';

/** Today's limit on one artifact body (lib/hub-store.ts ARTIFACT_MAX_BYTES). */
export const ARTIFACT_MAX_BYTES = 4 * 1024 * 1024;
/**
 * Total upload limit for one host. Refuse the new upload when it would exceed
 * the limit. Existing files may still be in use by a post.
 */
export const ARTIFACT_HOST_CAP_BYTES = 256 * 1024 * 1024;

export type RenderType = 'image' | 'html' | 'markdown';

/** The file types a post shows, with how each renders (today's POST_MEDIA_TYPES, bin/hub-commands.ts:293). */
export const MEDIA_TYPES: Record<string, RenderType> = {
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.webp': 'image', '.html': 'html', '.htm': 'html', '.md': 'markdown',
};

export const extOf = (name: string): string => { const m = /\.[A-Za-z0-9]+$/.exec(name); return m ? m[0].toLowerCase() : ''; };

/** The stored file's name inside the artifact, as today: media.<ext> for a picture, index.html or index.md for a page. */
export const entryFor = (type: RenderType, ext: string): string => (type === 'image' ? `media${ext}` : type === 'html' ? 'index.html' : 'index.md');

export const ArtifactPathParams = z.object({
  host: Host.openapi({ param: { name: 'host', in: 'path' } }),
  workspace: Workspace.openapi({ param: { name: 'workspace', in: 'path' } }),
  artifactId: SafeName.openapi({ param: { name: 'artifactId', in: 'path' }, example: 'p-2026-12-02-search-1.png' }),
});

export const ArtifactPutRequest = z.strictObject({
  name: z.string().min(1).max(200).refine((n) => MEDIA_TYPES[extOf(n)] !== undefined, `must end in ${Object.keys(MEDIA_TYPES).join(', ')}`)
    .openapi({ description: "The file's own name; its extension picks how it shows. The page shows it as the title.", example: 'search-phone.png' }),
  title: z.string().trim().min(1).max(300).optional().openapi({ description: 'Defaults to name.' }),
  content: z.string().max(Math.ceil(ARTIFACT_MAX_BYTES / 3) * 4 + 4).regex(/^[A-Za-z0-9+/]*={0,2}$/, 'must be base64')
    .openapi({ description: `The file's bytes in base64, at most ${ARTIFACT_MAX_BYTES} bytes before encoding.` }),
}).openapi('ArtifactPutRequest');
export type ArtifactPutRequest = z.output<typeof ArtifactPutRequest>;

export const ArtifactView = z.object({
  key: z.string().openapi({ example: 'artifact:macbook/sample-project/p-2026-12-02-search-1.png' }),
  host: Host, workspace: z.string(), id: z.string(),
  title: z.string(),
  type: z.string().openapi({ description: 'image, html or markdown.' }),
  entry: z.string(),
  w: z.number().nullable().openapi({ description: "A picture's width in pixels, read from its bytes." }),
  h: z.number().nullable(),
  bytes: z.number().nullable(),
  sha256: z.string().nullable(),
  url: z.string().openapi({ description: 'Where the page reads it.' }),
}).openapi('Artifact');

/** A page block's title from its file name, as today's page labels an attachment (lib/hub-viewer-page.ts attLabel). */
export function pageTitle(fileName: string, postTitle: string): string {
  const bare = fileName.replace(/[.](html?|md|png|jpe?g|gif|webp)$/i, '');
  return (!bare || /^(index|media|image|page)$/i.test(bare) ? postTitle : bare).slice(0, 120);
}
export type ArtifactView = z.output<typeof ArtifactView>;

export const ArtifactPutResponse = ArtifactView.extend({
  ok: z.literal(true),
  seq: z.number().int(),
  deduped: z.boolean(),
}).openapi('ArtifactPutResponse');
