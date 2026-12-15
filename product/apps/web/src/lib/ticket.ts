// Each feed read takes a ticket. A newer applied read invalidates older tickets. Starting or settling
// a write also invalidates outstanding reads so a late response cannot overwrite the change.
let issued = 0;
let applied = 0;
let latestRead = 0;
let writes = 0;
let retry: (() => void) | undefined;

export function begin(): number {
  retry = undefined; // This read already covers any missed signal.
  latestRead = ++issued;
  return latestRead;
}

// The server can send its only change event before a write receipt arrives. If a write overtook
// the last read, try once after all writes (including queued edits) settle. Leave a turn for the
// caller to apply its receipt and the live stream to start any already queued refresh.
function afterWrites(): void {
  const read = retry;
  if (writes || !read) return;
  setTimeout(() => {
    if (writes || read !== retry) return;
    retry = undefined;
    read();
  }, 0);
}

/** Only a response at least as recent as the last applied read or write may draw. */
export function land(ticket: number, refresh?: () => void): boolean {
  if (ticket < applied) {
    if (ticket === latestRead && refresh) {
      retry = refresh;
      afterWrites();
    }
    return false;
  }
  applied = ticket;
  return true;
}

/** Invalidate outstanding reads at both ends of the write. */
export function writing(): () => void {
  writes += 1;
  applied = ++issued;
  return () => {
    writes -= 1;
    applied = ++issued;
    afterWrites();
  };
}

/** For tests. */
export function resetTickets(): void {
  issued = applied = latestRead = writes = 0;
  retry = undefined;
}
