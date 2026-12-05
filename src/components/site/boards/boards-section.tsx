/*
 * The boards chapter: an always-dark band with a board the visitor can play, then predictions and the
 * Taste tab, each with a piece of the app, and the talk track in one line.
 */

import { BoardPhone } from "./board-phone";
import { PredictionsPanel, TastePanel } from "./panels";
import s from "./boards.module.css";

export function BoardsSection() {
  return (
    <section id="boards" className={`section ${s.band}`} aria-labelledby="boards-title">
      <div className="wrap">
        <header className={`center ${s.head}`}>
          <span className="kicker">Boards</span>
          <h2 id="boards-title" className="h2">
            Swipe a board to teach an agent your taste.
          </h2>
          <p className="lede">
            An agent builds a board of cards: looks, names, directions, plans.{" "}
            <b>Up is Love, right is Like, down is Mixed, left is Dislike.</b> Tap a card to add a note.
          </p>
        </header>

        <div className={s.play}>
          <BoardPhone />
          <p className={s.how}>Drag the card or tap an answer. The arrow keys work too, and Rewind takes one back.</p>
        </div>

        <div className={s.items}>
          <div className={s.item}>
            <h3>Predictions</h3>
            <p>
              The agent seals a prediction on every card before you swipe. When the round ends you see how many
              matched, and a score across boards shows whether it matches you more often.
            </p>
            <PredictionsPanel />
          </div>
          <div className={s.item}>
            <h3>The Taste tab</h3>
            <p>
              Your boards, a streak, your taste profile and Up next, which plays your boards one section at a
              time.
            </p>
            <TastePanel />
          </div>
        </div>

        <p className={s.talk}>
          <span className={s.rec} aria-hidden="true">
            <i />
            0:42
          </span>
          <span>
            <b>Talk track.</b> Turn it on and talk while you swipe. The server transcribes it and writes each
            card&rsquo;s words into its note.
          </span>
        </p>
      </div>
    </section>
  );
}
