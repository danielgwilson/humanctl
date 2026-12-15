// Settings lists each agent token from GET /api/tokens with host, name, scopes and last use.
// Machines hidden by source rules appear only while Hidden is on. Revoking a token requires
// two taps within four seconds. A revoked machine can reconnect with humanctl login.

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { SettingsRow, SettingsSection } from '@humanctl/ui/blocks/settings-screen';
import { Button } from '@humanctl/ui/primitives/button';

import { api, type TokenView } from '../lib/api';
import { hiddenOn, useHidden } from '../lib/hidden';
import { when } from '../lib/time';

const ARM_MS = 4000;

export function MachinesSection({ open }: { open: boolean }): ReactElement | null {
  const hiddenNow = useHidden().on;
  // Remember whether each request included hidden machines so its results disappear immediately
  // when Hidden turns off.
  const [read, setRead] = useState<{ tokens: TokenView[]; hidden: boolean } | null>(null);
  const tokens = read && !(read.hidden && !hiddenNow) ? read.tokens : null;
  const setTokens = (f: (list: TokenView[] | null) => TokenView[] | null): void => setRead((r) => (r ? { ...r, tokens: f(r.tokens) ?? [] } : r));
  const [armed, setArmed] = useState<string | null>(null);
  const disarm = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    // call() adds ?hidden=1 from hiddenOn() as it starts, so the same read tags the answer.
    const asked = hiddenOn();
    void api.tokens().then((r) => { if (live && r.ok) setRead({ tokens: r.data.tokens, hidden: asked }); });
    return () => { live = false; };
  }, [open, hiddenNow]);
  useEffect(() => () => { if (disarm.current) clearTimeout(disarm.current); }, []);

  const revoke = async (t: TokenView): Promise<void> => {
    if (armed !== t.tokenId) {
      setArmed(t.tokenId);
      if (disarm.current) clearTimeout(disarm.current);
      disarm.current = setTimeout(() => setArmed(null), ARM_MS);
      return;
    }
    setArmed(null);
    const r = await api.tokenRevoke(t.tokenId);
    if (r.ok) setTokens((list) => (list ? list.map((x) => (x.tokenId === t.tokenId ? r.data : x)) : list));
  };

  if (!tokens) return null;
  const live = tokens.filter((t) => !t.revokedAt).sort((a, b) => a.host.localeCompare(b.host) || a.createdAt.localeCompare(b.createdAt));
  const gone = tokens.length - live.length;
  return (
    <SettingsSection title="Machines">
      {live.length ? live.map((t) => (
        <SettingsRow
          key={t.tokenId}
          title={t.label ?? t.host}
          sub={`${t.host} · ${t.scopes.join(', ')} · ${t.lastUsedAt ? `last used ${when(t.lastUsedAt)}` : 'not used yet'}`}
          right={<Button variant="gray" onClick={() => void revoke(t)}>{armed === t.tokenId ? 'Tap again to revoke' : 'Revoke'}</Button>}
        />
      )) : <SettingsRow title="No machine is linked" sub="On a machine, run humanctl login and tap Allow on the link it prints." />}
      {gone ? <SettingsRow title={`${gone} revoked`} sub="A revoked machine gets back in with humanctl login." /> : null}
    </SettingsSection>
  );
}
