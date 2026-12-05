/*
 * GitHub's alert blockquotes as <Callout>. A page writes
 *
 *   > [!NOTE]
 *   > The server ships in the next npm release.
 *
 * which stays plain Markdown for /llms-full.txt and GitHub, and renders here as a callout.
 * NOTE, TIP and IMPORTANT render as a note; WARNING and CAUTION as a warning.
 */
import type { Blockquote, Paragraph, Root, RootContent, Text } from "mdast";

const KINDS: Record<string, "note" | "warning"> = {
  NOTE: "note",
  TIP: "note",
  IMPORTANT: "note",
  WARNING: "warning",
  CAUTION: "warning",
};

const MARKER = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\n?/;

interface MdxJsxFlowElement {
  type: "mdxJsxFlowElement";
  name: string;
  attributes: { type: "mdxJsxAttribute"; name: string; value: string }[];
  children: RootContent[];
}

function calloutOf(node: Blockquote): MdxJsxFlowElement | null {
  const first = node.children[0];
  if (!first || first.type !== "paragraph") return null;
  const lead = (first as Paragraph).children[0];
  if (!lead || lead.type !== "text") return null;
  const m = MARKER.exec((lead as Text).value);
  if (!m) return null;
  const rest = (lead as Text).value.slice(m[0].length);
  const para: Paragraph = {
    ...first,
    children: rest ? [{ ...lead, value: rest } as Text, ...first.children.slice(1)] : first.children.slice(1),
  };
  const children = (para.children.length ? [para, ...node.children.slice(1)] : node.children.slice(1)) as RootContent[];
  return {
    type: "mdxJsxFlowElement",
    name: "Callout",
    attributes: [{ type: "mdxJsxAttribute", name: "type", value: KINDS[m[1]!]! }],
    children,
  };
}

type Parent = { children: RootContent[] };

function walk(parent: Parent): void {
  parent.children = parent.children.map((child) => {
    if (child.type === "blockquote") {
      const callout = calloutOf(child);
      if (callout) return callout as unknown as RootContent;
    }
    if ("children" in child && Array.isArray(child.children)) walk(child as Parent);
    return child;
  });
}

export function remarkCallout() {
  return (tree: Root): void => {
    walk(tree as Parent);
  };
}
