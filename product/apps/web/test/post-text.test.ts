import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { richText } from '@humanctl/ui/blocks/post-text';

it('makes only complete post addresses into local result links', () => {
  const host = 'h'.repeat(64);
  const workspace = 'w'.repeat(80);
  const id = 'A'.repeat(128);
  const path = `/i/${host}/${workspace}/${id}`;
  expect(renderToStaticMarkup(richText(`[Result](${path})`))).toContain(`href="${path}"`);
  for (const bad of [
    '/i/Host/room/id', '/i/host/Room/id', '/I/host/room/id', '/i/host/../id', '/i/host/room/id?q=1',
    `/i/${host}h/room/id`, `/i/host/${workspace}w/id`, `/i/host/room/${id}A`,
  ]) expect(renderToStaticMarkup(richText(`[Result](${bad})`))).not.toContain('href=');
  expect(renderToStaticMarkup(richText('HTTPS://example.org/Plan'))).toContain('href="HTTPS://example.org/Plan"');
});
