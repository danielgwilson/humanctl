/*
 * Compiles one docs page's MDX at build time with Fumadocs' runtime preset: heading ids, the table of contents,
 * structured data for search, Shiki code in light and dark, steps and callouts. Every docs route is static, so this
 * runs while `next build` renders the pages and never at request time. No bundler loader is needed, which keeps
 * next.config.ts untouched.
 */
import { evaluate } from "@mdx-js/mdx";
import { mdxPreset } from "fumadocs-core/content/mdx/preset-runtime";
import { remarkSteps } from "fumadocs-core/mdx-plugins/remark-steps";
import type { StructuredData } from "fumadocs-core/mdx-plugins/remark-structure";
import type { TOCItemType } from "fumadocs-core/toc";
import type { MDXContent } from "mdx/types";
import * as runtime from "react/jsx-runtime";
import { remarkCallout } from "./remark-callout";

export interface CompiledDoc {
  Content: MDXContent;
  toc: TOCItemType[];
  structuredData: StructuredData;
}

const preset = mdxPreset({
  remarkPlugins: [remarkCallout, remarkSteps],
  remarkImageOptions: false,
  remarkNpmOptions: false,
  remarkCodeTabOptions: false,
  rehypeCodeOptions: {
    themes: { light: "github-light", dark: "github-dark" },
    defaultColor: false,
    langs: ["bash", "json", "ts", "ini"],
    lazy: false,
    fallbackLanguage: "text",
  },
});

const compiled = new Map<string, Promise<CompiledDoc>>();

/** A Markdown table reaches the search index as its raw pipes. Keep the cells, joined by a dot, and drop the
 *  separator row, so a result reads "post · Post and update its posts". */
function plainTable(text: string): string {
  if (!text.trimStart().startsWith("|")) return text;
  return text
    .split("|")
    .map((cell) => cell.replace(/`/g, "").trim())
    .filter((cell) => cell !== "" && !/^:?-{3,}:?$/.test(cell))
    .join(" · ");
}

function cleanIndex(data: StructuredData): StructuredData {
  return { ...data, contents: data.contents.map((c) => ({ ...c, content: plainTable(c.content) })) };
}

async function run(body: string): Promise<CompiledDoc> {
  const mod = await evaluate(body, { ...(await preset), ...runtime, baseUrl: import.meta.url });
  return {
    Content: mod.default,
    toc: (mod.toc ?? []) as TOCItemType[],
    structuredData: cleanIndex((mod.structuredData ?? { headings: [], contents: [] }) as StructuredData),
  };
}

/** The compiled page, once per file per build process. */
export function compileDoc(file: string, body: string): Promise<CompiledDoc> {
  let hit = compiled.get(file);
  if (!hit) {
    hit = run(body);
    compiled.set(file, hit);
  }
  return hit;
}
