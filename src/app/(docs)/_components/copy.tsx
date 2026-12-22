"use client";

import { track } from "@/lib/site-events";
import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { CheckIcon, CopyIcon } from "./icons";

function useCopied(code = false): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const copy = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      track(code && text.includes("npm install -g humanctl\nhumanctl start") ? "install_copied" : "guide_copied");
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    }).catch(() => setCopied(false));
  };
  return [copied, copy];
}

type PreProps = ComponentProps<"pre"> & { title?: string; allowCopy?: string | boolean; icon?: ReactNode };

/** The pre's own attributes, without Shiki's icon and inline colors (the CSS sets both themes' colors). */
function preAttrs(props: Omit<PreProps, "title" | "allowCopy" | "children" | "className">): ComponentProps<"pre"> {
  const out: Omit<PreProps, "title" | "allowCopy" | "children" | "className"> = { ...props };
  delete out.icon;
  delete out.style;
  return out;
}

/** A code block from Shiki, with its title when the block has one and a copy button. */
export function CodeBlock({ title, allowCopy, children, className, ...rest }: PreProps) {
  const pre = useRef<HTMLPreElement>(null);
  const [copied, copy] = useCopied(true);
  const canCopy = allowCopy !== "false" && allowCopy !== false;
  const button = canCopy ? (
    <button
      type="button"
      className="d-copy"
      data-copied={copied}
      onClick={() => copy((pre.current?.textContent ?? "").replace(/\n$/, ""))}
      aria-label={copied ? "Copied" : "Copy the code"}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </button>
  ) : null;
  return (
    <figure className="d-code" data-titled={Boolean(title)}>
      {title ? (
        <figcaption className="d-code-title">
          <span>{title}</span>
          {button}
        </figcaption>
      ) : null}
      <div className="d-code-body">
        <pre ref={pre} className={className} {...preAttrs(rest)}>
          {children}
        </pre>
        {title ? null : button}
      </div>
    </figure>
  );
}

/** Copies the page as Markdown, for pasting into an agent's chat. */
export function CopyPage({ markdown }: { markdown: string }) {
  const [copied, copy] = useCopied();
  return (
    <button type="button" className="d-pagebtn" data-copied={copied} onClick={() => copy(markdown)}>
      {copied ? <CheckIcon /> : <CopyIcon />}
      <span>{copied ? "Copied" : "Copy as Markdown"}</span>
    </button>
  );
}

/** A prompt to paste into a coding agent, in its own box with one copy button. */
export function AgentPrompt({ text, label = "Prompt for your coding agent" }: { text: string; label?: string }) {
  const [copied, copy] = useCopied();
  return (
    <figure className="d-prompt">
      <figcaption className="d-prompt-head">
        <span>{label}</span>
        <button type="button" className="d-pagebtn" data-copied={copied} onClick={() => copy(text)}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          <span>{copied ? "Copied" : "Copy prompt"}</span>
        </button>
      </figcaption>
      <p className="d-prompt-text">{text}</p>
    </figure>
  );
}
