import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyPage } from "../../_components/copy";
import { ArrowIcon } from "../../_components/icons";
import { mdxComponents } from "../../_components/mdx";
import { Toc, TocFold, TocProvider } from "../../_components/toc";
import { compileDoc } from "../../_lib/compile";
import { groupOf, neighbours, pageMarkdown, source } from "../../_lib/source";

type Props = { params: Promise<{ slug?: string[] }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = source.getPage(slug);
  if (!page) notFound();
  const isHome = !slug?.length;
  return {
    title: isHome ? { absolute: "Docs · humanctl" } : page.data.title,
    description: page.data.description,
    alternates: { canonical: page.url },
    openGraph: { title: `${page.data.title} · humanctl docs`, description: page.data.description, url: page.url },
  };
}

export default async function DocPage({ params }: Props) {
  const { slug } = await params;
  const page = source.getPage(slug);
  if (!page) notFound();
  const { Content, toc } = await compileDoc(page.data.file, page.data.body);
  const { prev, next } = neighbours(page.url);
  const group = groupOf(page.url);

  return (
    <TocProvider toc={toc}>
      <div className="d-page">
        <article className="d-article">
          <header className="d-pagehead">
            {group ? <p className="d-eyebrow">{group}</p> : null}
            <h1 className="d-title">{page.data.title}</h1>
            <p className="d-lede">{page.data.description}</p>
            <div className="d-pageactions">
              <CopyPage markdown={pageMarkdown(page)} />
              <a className="d-pagebtn" href="/llms-full.txt">
                <span>All docs as text</span>
              </a>
            </div>
            <TocFold toc={toc} />
          </header>
          <div className="d-prose">
            <Content components={mdxComponents} />
          </div>
          <nav className="d-pager" aria-label="More pages">
            {prev ? (
              <Link className="d-pager-link" data-dir="prev" href={prev.url}>
                <span className="d-pager-dir">Previous</span>
                <span className="d-pager-title">{prev.title}</span>
              </Link>
            ) : (
              <span />
            )}
            {next ? (
              <Link className="d-pager-link" data-dir="next" href={next.url}>
                <span className="d-pager-dir">
                  Next <ArrowIcon />
                </span>
                <span className="d-pager-title">{next.title}</span>
              </Link>
            ) : null}
          </nav>
        </article>
        <aside className="d-tocwrap">
          <Toc toc={toc} />
        </aside>
      </div>
    </TocProvider>
  );
}
