"use client";

import { track } from "@/lib/site-events";
import { useState } from "react";
import { G } from "@/components/app-ui/icons";
import styles from "./copy-line.module.css";

/** One shell command in mono with a copy button. */
export function CopyLine({ command, prompt = "$" }: { command: string; prompt?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      track(command.startsWith("npm install ") ? "install_copied" : "command_copied");
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className={styles.line}>
      <code>
        <span className={styles.ps} aria-hidden="true">
          {prompt}{" "}
        </span>
        {command}
      </code>
      <button type="button" className={styles.copy} onClick={copy} aria-label={copied ? "Copied" : `Copy ${command}`}>
        <G name={copied ? "check" : "copy"} />
      </button>
    </div>
  );
}
