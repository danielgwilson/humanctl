/* What each Markdown element renders as on a docs page. */
import type { MDXComponents } from "mdx/types";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { AgentPrompt, CodeBlock } from "./copy";
import { ArrowIcon, InfoIcon, WarnIcon } from "./icons";

function heading(Tag: "h2" | "h3" | "h4") {
  return function Heading({ id, children, ...rest }: ComponentProps<"h2">) {
    return (
      <Tag id={id} className="d-h" {...rest}>
        {id ? (
          <a href={`#${id}`} className="d-h-link">
            {children}
          </a>
        ) : (
          children
        )}
      </Tag>
    );
  };
}

function A({ href = "", children, ...rest }: ComponentProps<"a">) {
  if (href.startsWith("/docs") || href.startsWith("#")) {
    return (
      <Link href={href} {...rest}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}

export function Callout({ type = "note", children }: { type?: "note" | "warning"; children: ReactNode }) {
  return (
    <div className="d-callout" data-type={type} role="note">
      <span className="d-callout-icon">{type === "warning" ? <WarnIcon /> : <InfoIcon />}</span>
      <div className="d-callout-body">{children}</div>
    </div>
  );
}

/** A grid of links to the pages most people open first. */
export function Cards({ children }: { children: ReactNode }) {
  return <div className="d-cards">{children}</div>;
}

export function Card({ href, title, children }: { href: string; title: string; children?: ReactNode }) {
  return (
    <Link href={href} className="d-card">
      <span className="d-card-title">
        {title}
        <ArrowIcon />
      </span>
      {children ? <span className="d-card-text">{children}</span> : null}
    </Link>
  );
}

function Table(props: ComponentProps<"table">) {
  return (
    <div className="d-table" tabIndex={0} role="region" aria-label="Table">
      <table {...props} />
    </div>
  );
}

/** Inline code. A short one (a flag, a command, a path) stays on one line, so `--json` never breaks after its dashes;
 *  a long one may wrap. Code inside a block has Shiki's spans as children, never a plain string. */
function Code({ children, className, ...rest }: ComponentProps<"code">) {
  const short = typeof children === "string" && children.length <= 32;
  const cls = [className, short ? "d-nowrap" : undefined].filter(Boolean).join(" ");
  return (
    <code className={cls || undefined} {...rest}>
      {children}
    </code>
  );
}

export const mdxComponents: MDXComponents = {
  code: Code,
  h2: heading("h2"),
  h3: heading("h3"),
  h4: heading("h4"),
  a: A,
  pre: CodeBlock,
  table: Table,
  Callout,
  Cards,
  Card,
  AgentPrompt,
};
