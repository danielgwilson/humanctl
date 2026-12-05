// The search index, built once at build time and searched in the browser (components/search.tsx).
import { createFromSource } from "fumadocs-core/search/server";
import { source } from "../../_lib/source";

export const dynamic = "force-static";
export const revalidate = false;

export const GET = createFromSource(source).staticGET;
