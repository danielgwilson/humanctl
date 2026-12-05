/*
 * Invented demo data for the laptop and phone chapter. Three questions take turns arriving on both screens; the
 * posts under them are the same on both. Same world as app-ui/demo.ts.
 */
import { POSTS, type DemoPost } from "@/components/app-ui/demo";

export type Question = {
  post: DemoPost;
  options: { id: string; label: string; recommended?: boolean }[];
};

export const QUESTIONS: Question[] = [
  {
    post: { ...POSTS.radar, blocks: undefined },
    options: [
      { id: "ship", label: "Ship tonight", recommended: true },
      { id: "monday", label: "Wait for Monday" },
    ],
  },
  {
    post: {
      id: "seatmap",
      agent: "claude",
      hue: "purple",
      project: "kiln",
      machine: "build",
      needsYou: true,
      title: "Turn on the seat map for everyone tomorrow?",
      body: "All 8 booking tests pass. The front desk tablet has used it since Tuesday with no double bookings.",
      when: "Just now",
    },
    options: [
      { id: "on", label: "Turn it on", recommended: true },
      { id: "desk", label: "Front desk only" },
    ],
  },
  {
    post: {
      id: "nightly",
      agent: "codex",
      hue: "teal",
      project: "switchyard",
      machine: "build",
      needsYou: true,
      title: "Move the nightly deploy to 2 AM?",
      body: "The 11 PM deploy ran into the backup on 4 of the last 14 nights. Nothing else runs at 2 AM.",
      when: "Just now",
    },
    options: [
      { id: "two", label: "Move to 2 AM", recommended: true },
      { id: "keep", label: "Keep 11 PM" },
    ],
  },
];

/** The posts already in the feed, under whatever arrives. */
export const BASE: DemoPost[] = [POSTS.servings, POSTS.importer, POSTS.deploys];

export const BASE_POSTS = 195;
export const BASE_NEED_YOU = 5;
