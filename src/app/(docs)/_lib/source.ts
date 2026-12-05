/*
 * The docs pages: every content/docs/*.mdx file, ordered by content/docs/meta.json, as a Fumadocs source. The page
 * tree drives the sidebar, the search index and /llms.txt. Files are read once when the module loads, at build time.
 */
import fs from "node:fs";
import path from "node:path";
import { frontmatter } from "fumadocs-core/content/md/frontmatter";
import { loader, type MetaData, type PageData, type StaticSource } from "fumadocs-core/source";
import { compileDoc } from "./compile";

export const SITE = "https://humanctl.com";
export const GITHUB_URL = "https://github.com/danielgwilson/humanctl";

const CONTENT_DIR = path.join(process.cwd(), "content", "docs");

export interface DocData extends PageData {
  title: string;
  description: string;
  /** The file under content/docs. */
  file: string;
  /** The page's Markdown with the frontmatter taken off. */
  body: string;
}

function str(data: unknown, key: string, file: string): string {
  const v = data && typeof data === "object" ? (data as Record<string, unknown>)[key] : undefined;
  if (typeof v !== "string" || !v.trim()) throw new Error(`content/docs/${file}: frontmatter needs ${key}`);
  return v.trim();
}

function readPages(): StaticSource<{ pageData: DocData; metaData: MetaData }>["files"] {
  const names = fs.readdirSync(CONTENT_DIR).filter((f) => f.endsWith(".mdx")).sort();
  const pages = names.map((file) => {
    const raw = fs.readFileSync(path.join(CONTENT_DIR, file), "utf8");
    const { data, content } = frontmatter(raw);
    const body = content.replace(/^\s+/, "");
    const doc: DocData = {
      title: str(data, "title", file),
      description: str(data, "description", file),
      file,
      body,
      structuredData: () => compileDoc(file, body).then((c) => c.structuredData),
    };
    return { type: "page" as const, path: file, absolutePath: path.join(CONTENT_DIR, file), data: doc };
  });
  const meta = JSON.parse(fs.readFileSync(path.join(CONTENT_DIR, "meta.json"), "utf8")) as MetaData;
  return [...pages, { type: "meta" as const, path: "meta.json", data: meta }];
}

export const source = loader({
  baseUrl: "/docs",
  source: { files: readPages() },
});

export type DocPage = (typeof source)["$inferPage"];

export interface NavItem {
  title: string;
  url: string;
}
export interface NavGroup {
  name: string;
  items: NavItem[];
}

function text(node: unknown): string {
  return typeof node === "string" ? node : "";
}

/** The sidebar: meta.json's separators start groups, its pages fill them. */
export function navGroups(): NavGroup[] {
  const groups: NavGroup[] = [];
  for (const node of source.pageTree.children) {
    if (node.type === "separator") groups.push({ name: text(node.name), items: [] });
    else if (node.type === "page") {
      if (!groups.length) groups.push({ name: "", items: [] });
      groups[groups.length - 1]!.items.push({ title: text(node.name), url: node.url });
    }
  }
  return groups;
}

/** Every page in sidebar order, with the group it sits in. */
export function orderedPages(): (NavItem & { group: string })[] {
  return navGroups().flatMap((g) => g.items.map((i) => ({ ...i, group: g.name })));
}

export function neighbours(url: string): { prev?: NavItem; next?: NavItem } {
  const all = orderedPages();
  const at = all.findIndex((p) => p.url === url);
  if (at < 0) return {};
  return { prev: all[at - 1], next: all[at + 1] };
}

export function groupOf(url: string): string {
  return orderedPages().find((p) => p.url === url)?.group ?? "";
}

/** A page as plain Markdown, for agents: its title, its description, then its body as written. */
/** The page components an agent reading Markdown has no use for, written as plain Markdown instead. */
function plainComponents(body: string): string {
  return body
    .replace(/^<\/?Cards>\n?/gm, "")
    .replace(/^<Card href="([^"]+)" title="([^"]+)">([\s\S]*?)<\/Card>$/gm, (_m, href: string, t: string, text: string) =>
      `- [${t}](${href.startsWith("/") ? SITE + href : href}): ${text.trim()}`,
    )
    .replace(/^<AgentPrompt text="([^"]+)" \/>$/gm, (_m, text: string) => "```text\n" + text + "\n```");
}

export function pageMarkdown(page: DocPage): string {
  const { title, description, body } = page.data;
  return `# ${title}\n\n> ${description}\n\nSource: ${SITE}${page.url}\n\n${plainComponents(body).trimEnd()}\n`;
}
