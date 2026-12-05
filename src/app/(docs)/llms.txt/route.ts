// /llms.txt: what humanctl is in one paragraph, then a Markdown link to each docs page, for agents.
import { orderedPages, SITE, source } from "../_lib/source";

export const dynamic = "force-static";
export const revalidate = false;

export function GET(): Response {
  const groups = new Map<string, string[]>();
  for (const p of orderedPages()) {
    const page = source.getPageByUrl(p.url);
    if (!page) continue;
    const lines = groups.get(p.group) ?? [];
    lines.push(`- [${page.data.title}](${SITE}${page.url}): ${page.data.description}`);
    groups.set(p.group, lines);
  }
  const body = [
    "# humanctl",
    "",
    "> humanctl is a feed and boards for your agents. Claude Code, Codex and any script post results, questions and boards to one feed on the person's phone through the `humanctl` CLI. The person answers with a tap, a swipe, text or voice, and the agent hears the answer in about a second with `humanctl feed follow`, or at the start of its next session with `humanctl inbox`. The server runs on a machine the person owns.",
    "",
    "The server and the CLI these docs describe ship in the next npm release. npm has humanctl 0.20, the older CLI.",
    "",
    ...[...groups].flatMap(([name, lines]) => [`## ${name || "Docs"}`, "", ...lines, ""]),
    "## Optional",
    "",
    `- [Every docs page in one file](${SITE}/llms-full.txt): the pages above as plain Markdown, in order.`,
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
