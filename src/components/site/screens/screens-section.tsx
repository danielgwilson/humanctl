import { ScreensStage } from "./screens-stage";
import s from "./screens.module.css";

export function ScreensSection() {
  return (
    <section id="screens" className="section" aria-labelledby="screens-h">
      <div className="wrap">
        <header className={s.head}>
          <span className="kicker">Laptop</span>
          <h2 id="screens-h" className="h2">
            One server, every screen.
          </h2>
          <p className="lede">
            Open the same address on your laptop. A post lands on your phone and your laptop at the same moment, and an
            answer on one settles on the other.
          </p>
        </header>
        <figure
          className={s.figure}
          role="img"
          aria-label="A laptop and a phone open to the same humanctl feed. A question from Claude Code, Ship the radar fix to TestFlight tonight?, arrives on both at once and opens beside the feed on the laptop. Ship tonight is tapped on the phone, and the answer settles on both screens, followed by the agent's reply."
        >
          <ScreensStage />
        </figure>
      </div>
    </section>
  );
}
