/*
 * Invented demo data for the laptop and phone chapter. Three questions take turns arriving on both screens; the
 * posts under them are the same on both. Same world as app-ui/demo.ts.
 */
import { POSTS, RADAR_REPLY, type DemoPost } from "@/components/app-ui/demo";

export type Question = {
  post: DemoPost;
  options: { id: string; label: string; detail: string; recommended?: boolean }[];
  reply: string;
  replyAt: string;
};

export const QUESTIONS: Question[] = [
  {
    post: { ...POSTS.radar, blocks: undefined },
    options: [
      { id: "ship", label: "Ship tonight", detail: "Build 214 at 9 PM", recommended: true },
      { id: "monday", label: "Wait for Monday", detail: "Monday at 9 AM" },
    ],
    reply: RADAR_REPLY.ship,
    replyAt: "8:41 PM",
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
      { id: "on", label: "Turn it on", detail: "Tomorrow at 8 AM", recommended: true },
      { id: "desk", label: "Front desk only", detail: "One more week" },
    ],
    reply: "Turning it on at 8 AM. The old list stays behind a Seats as list button for a week.",
    replyAt: "8:44 PM",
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
      { id: "two", label: "Move to 2 AM", detail: "Starting tonight", recommended: true },
      { id: "keep", label: "Keep 11 PM", detail: "No change" },
    ],
    reply: "Moved. Tonight's deploy runs at 2 AM, and the timings go in tomorrow's post.",
    replyAt: "8:47 PM",
  },
];

/** The posts already in the feed, under whatever arrives. */
export const BASE: DemoPost[] = [POSTS.servings, POSTS.importer, POSTS.deploys];

export const BASE_POSTS = 195;
export const BASE_NEED_YOU = 5;
