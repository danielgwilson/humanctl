// Hide and unhide one post, or everything from its project, at the end of an open post's Details
// (lib/hub-hidden-page.ts:363-370 hidRowsHtml, :88-95 .hid-row and .hid-foot): two rows in the accent in one
// grouped box, and a line that says where hidden things are listed.
import type { ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';

export interface HiddenRowsProps {
  /** The post is hidden now (it shows because hidden things are showing): the first row reads Unhide post. */
  hidden: boolean;
  /** The project the page shows for the post (the sender's project, else its repo); no second row without one. */
  project?: string;
  /** A rule on that project hides it now: the second row reads Stop hiding everything from it. */
  projectHidden?: boolean;
  onItem: () => void;
  onProject?: () => void;
}

const ROW = 'relative flex min-h-tap-target w-full items-center px-row-inset text-left type-body text-tint-text not-first:hairline-t hairline-start-row-inset transition-hover active:bg-fill-default pointer-hover:bg-fill-default';

export function HiddenRows({ hidden, project, projectHidden = false, onItem, onProject }: HiddenRowsProps): ReactElement {
  return (
    <div data-slot="hidden-rows">
      <div className="squircle relative mt-12 overflow-hidden rounded-control bg-bg-grouped">
        <Pressable type="button" onClick={onItem} className={ROW}>{hidden ? 'Unhide post' : 'Hide post'}</Pressable>
        {project && onProject ? (
          <Pressable type="button" onClick={onProject} className={ROW}>
            <span className="min-w-0 wrap-anywhere">{`${projectHidden ? 'Stop hiding everything from' : 'Hide everything from'} ${project}`}</span>
          </Pressable>
        ) : null}
      </div>
      <p className="mx-12 mt-8 type-footnote text-label-secondary">What is hidden is listed on Taste, under Hidden, where each can be shown again.</p>
    </div>
  );
}
