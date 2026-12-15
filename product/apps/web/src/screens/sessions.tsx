// The /sessions screen shows each machine's latest humanctl sessions push (lib/sessions.ts).
// Read GET /api/machines on open and on each app refresh, including live changes and periodic polls.

import { useEffect, useState, type ReactElement } from 'react';
import { SessionList } from '@humanctl/ui/blocks/session-list';
import { EmptyState } from '@humanctl/ui/ios/empty-state';
import { NavBar } from '@humanctl/ui/ios/nav-bar';
import { PushScreen } from '@humanctl/ui/ios/push-screen';

import { SIGN_IN_LINE } from '../app';
import { api, type MachineView } from '../lib/api';
import { back } from '../lib/route';
import { sessionsView } from '../lib/sessions';

export interface SessionsScreenProps {
  open: boolean;
  /** Bumps on every read the app makes; the screen reads again with it. */
  tick: number;
}

export function SessionsScreen({ open, tick }: SessionsScreenProps): ReactElement {
  const [machines, setMachines] = useState<MachineView[] | null>(null);
  const [failed, setFailed] = useState<{ signedOut: boolean } | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    void api.machines().then((r) => {
      if (!live) return;
      if (r.ok) { setMachines(r.data.machines); setFailed(null); } else setFailed({ signedOut: r.signedOut });
    });
    return () => { live = false; };
  }, [open, tick]);

  const view = machines ? sessionsView(machines) : null;
  return (
    <PushScreen open={open} bar={<NavBar title="Sessions" back={{ label: 'Feed', onClick: () => back({ screen: 'feed' }) }} hairline />}>
      {failed?.signedOut ? <EmptyState title={SIGN_IN_LINE} /> : null}
      {failed && !failed.signedOut && !view ? <EmptyState title="Can not reach humanctl, retrying" /> : null}
      {view && !view.machines.length ? <EmptyState title="No sessions yet" detail="A machine sends its list with humanctl sessions push." /> : null}
      {view && view.machines.length ? <SessionList summary={view.summary} machines={view.machines} /> : null}
    </PushScreen>
  );
}
