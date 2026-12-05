// /llms-full.txt: every docs page as plain Markdown, in sidebar order.
import { orderedPages, pageMarkdown, source } from "../_lib/source";

export const dynamic = "force-static";
export const revalidate = false;

export function GET(): Response {
  const pages = orderedPages()
    .map((p) => source.getPageByUrl(p.url))
    .filter((p) => p !== undefined)
    .map(pageMarkdown);
  return new Response(pages.join("\n---\n\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
