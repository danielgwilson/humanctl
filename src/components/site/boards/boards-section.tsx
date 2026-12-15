/*
 * The boards chapter: an always-dark band with a board the visitor can play, then predictions and the
 * Taste tab, each with a piece of the app.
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
            An agent makes a deck to learn which designs, names or plans you like.{" "}
            <b>Swipe up for Love, right for Like, down for Mixed and left for Dislike.</b>{" "}
            In the installed app, you can also comment on each card.
          </p>
        </header>

        <div className={s.play}>
          <BoardPhone />
          <p className={s.how}>In this demo, drag a card or tap a button to vote. Use Rewind to undo.</p>
        </div>

        <div className={s.items}>
          <div className={s.item}>
            <h3>Predictions</h3>
            <p>
              Before you swipe, the agent guesses your answer to each card. At the end, you see how many guesses
              were right. Over many boards, you can see if it gets better.
            </p>
            <PredictionsPanel />
          </div>
          <div className={s.item}>
            <h3>The Taste tab</h3>
            <p>
              All your boards in one place. It keeps your streak and picks what to swipe next.
            </p>
            <TastePanel />
          </div>
        </div>
      </div>
    </section>
  );
}
