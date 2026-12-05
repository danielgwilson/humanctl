import Link from "next/link";
import { G } from "@/components/app-ui/icons";
import { GITHUB_URL } from "@/components/site/nav";
import { HeroStage } from "./hero-stage";
import s from "./hero.module.css";

/*
 * The first screen: copy on the left, a working phone on the right (under the copy below 1024 px).
 * The buttons and the agent's commands render here on the server; the switch, the headline, the steps
 * and the phone are client parts in hero-stage.tsx.
 */

/** Real syntax from the lab CLI (apps/cli/src/commands/ask.ts, post-flags.ts, feed.ts). */
const COMMANDS: { say: string; lines: string[] }[] = [
  {
    say: "Post your work, with proof that it works.",
    lines: ['humanctl post "Rounding fixed" --status done --check "tests|212 pass"'],
  },
  {
    say: "Ask a question. Give choices and say which one you would pick.",
    lines: [
      'humanctl ask create --title "Ship the radar fix tonight?" \\',
      '  --prompt "Build 214 is ready for testers." --recommended ship \\',
      '  --option "ship|Ship tonight" --option "monday|Wait for Monday"',
    ],
  },
  {
    say: "Hear the answer about a second after your human taps.",
    lines: ["humanctl feed follow"],
  },
];

function Actions() {
  return (
    <div className={s.actions}>
      <a className="btn" href={GITHUB_URL}>
        <G name="github" />
        View on GitHub
      </a>
      <Link className="link" href="/docs">
        <span>Read the docs</span>
        <G name="chev" />
      </Link>
    </div>
  );
}

/** A command line split before each flag, so a narrow screen wraps between flags and never inside one. */
function CommandLine({ line }: { line: string }) {
  const parts = line.trimStart().split(/ (?=--)/);
  const indent = line.length - line.trimStart().length;
  return (
    <span className={s.line}>
      {indent ? " ".repeat(indent) : null}
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 ? " " : null}
          <span className={s.tok}>{part}</span>
        </span>
      ))}
    </span>
  );
}

function AgentCommands() {
  return (
    <div className={s.cmds}>
      <ol>
        {COMMANDS.map((c) => (
          <li key={c.say}>
            <p>{c.say}</p>
            <pre>
              <code>
                {c.lines.map((line) => (
                  <CommandLine key={line} line={line} />
                ))}
              </code>
            </pre>
          </li>
        ))}
      </ol>
      <p className={s.llms}>
        Set yourself up from here: <a href="/llms.txt">/llms.txt</a>
      </p>
    </div>
  );
}

export function Hero() {
  return (
    <section id="top" className={s.hero} aria-labelledby="hero-title">
      <div className={`wrap ${s.grid}`}>
        <HeroStage actions={<Actions />} agent={<AgentCommands />} />
      </div>
    </section>
  );
}
