// The full-screen /link/<code> page for humanctl login shows the requesting machine, requested scopes
// and terminal code before approval or denial. Only signed-in users can access the page and its data.
// The server rejects agent tokens here (routes/link.ts, routes/web.ts).

import { useEffect, useState, type ReactElement } from 'react';
import { SettingsRow, SettingsScreen, SettingsSection } from '@humanctl/ui/blocks/settings-screen';
import { NavBar } from '@humanctl/ui/ios/nav-bar';
import { Button } from '@humanctl/ui/primitives/button';

import { api, type LinkView } from '../lib/api';
import { go } from '../lib/route';
import { clock, when } from '../lib/time';

/** Describe the permissions each scope grants the machine's agents. */
export const SCOPE_WORDS: Record<string, string> = {
  post: 'Post to your feed and reply in its threads',
  'board.put': 'Put boards for you to answer',
  'answers.read': 'Read your answers, votes and notes',
  'feed.read': 'Follow the feed as you act on it',
};

/** The scopes as one sentence: "Post to your feed ..., put boards ..., and follow the feed as you act on it." */
export function scopeSentence(scopes: string[]): string {
  const parts = scopes.map((s, i) => { const w = SCOPE_WORDS[s] ?? s; return i ? w.charAt(0).toLowerCase() + w.slice(1) : w; });
  return `${parts.length > 1 ? `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)!}` : parts[0] ?? ''}.`;
}

type State = { kind: 'loading' } | { kind: 'gone' } | { kind: 'failed'; signedOut: boolean } | { kind: 'ready'; link: LinkView };

export function LinkScreen({ code }: { code: string }): ReactElement {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void api.link(code).then((r) => {
      if (!live) return;
      if (r.ok) setState({ kind: 'ready', link: r.data });
      else setState(r.status === 404 ? { kind: 'gone' } : { kind: 'failed', signedOut: r.signedOut });
    });
    return () => { live = false; };
  }, [code]);

  const decide = async (how: 'allow' | 'deny'): Promise<void> => {
    setBusy(true);
    const r = await api.linkDecide(code, how);
    setBusy(false);
    if (r.ok) setState({ kind: 'ready', link: r.data });
    else setState(r.status === 404 ? { kind: 'gone' } : { kind: 'failed', signedOut: r.signedOut });
  };

  const link = state.kind === 'ready' ? state.link : null;
  return (
    <SettingsScreen
      open
      labelledBy="link-title"
      bar={<NavBar title="Link a machine" back={{ label: 'Feed', onClick: () => go({ screen: 'feed' }) }} hairline />}
      footnote={link?.status === 'pending' ? `Nothing is issued until you tap Allow. This link ends at ${clock(new Date(link.expiresAt))}.` : ''}
    >
      {state.kind === 'loading' ? <SettingsSection><SettingsRow title="Loading the link" /></SettingsSection> : null}
      {state.kind === 'gone' ? (
        <SettingsSection>
          <SettingsRow title="This link has ended" sub={`It expired, was used, or never existed. Run humanctl login on the machine again for a new one.`} />
        </SettingsSection>
      ) : null}
      {state.kind === 'failed' ? (
        <SettingsSection>
          <SettingsRow title={state.signedOut ? 'Sign-in needed' : 'The link did not load'} sub={state.signedOut ? 'Reload the page to sign in.' : 'Reload the page to try again.'} />
        </SettingsSection>
      ) : null}
      {link ? (
        <>
          {/* Show existing tokens above the decision. Keep Allow visible at a viewport height of 797 px. */}
          {link.status === 'pending' && link.existing.length ? (
            <SettingsSection>
              <SettingsRow
                title={`${link.host} already has ${link.existing.length === 1 ? '1 token' : `${link.existing.length} tokens`}`}
                sub={`${link.existing.map((e) => `${e.label ?? link.host}, ${e.lastUsedAt ? `last used ${when(e.lastUsedAt)}` : 'not used yet'}`).join('; ')}. Allowing adds another that writes as ${link.host}.`}
              />
            </SettingsSection>
          ) : null}
          {link.status === 'pending' ? (
            <SettingsSection>
              {/* Repeat the source address and terminal code beside the decision buttons. */}
              <SettingsRow
                title={`Let ${link.host} in?`}
                sub={`Asked from ${link.from ?? 'an unknown address'} · code ${link.code}`}
                right={<><Button variant="gray" disabled={busy} onClick={() => void decide('deny')}>Deny</Button><Button variant="fill" disabled={busy} onClick={() => void decide('allow')}>Allow</Button></>}
              />
            </SettingsSection>
          ) : (
            <SettingsSection>
              <SettingsRow
                title={link.status === 'allowed' ? `Allowed: ${link.host} is linked` : 'Denied'}
                sub={link.status === 'allowed'
                  ? 'It picks up its token on its next check, within a few seconds. Revoke it any time from Settings, Machines.'
                  : 'Nothing was issued. The machine says so and stops.'}
              />
            </SettingsSection>
          )}
          <SettingsSection title="The machine">
            {/* Wrap long hosts and names below their labels to avoid overlap at 440 px. */}
            <SettingsRow title="Host" sub={link.host} />
            <SettingsRow title="Name" sub={link.label} />
            <SettingsRow title="Agent" right={link.harness ?? 'Not named'} />
            <SettingsRow title="Code" sub="The same code is on the machine's screen." right={link.code} />
            <SettingsRow title="Asked from" sub={`${link.from ?? 'Not known'}, the network address the request came from.`} />
          </SettingsSection>
          {/* Summarize the requested permissions in a single row. */}
          <SettingsSection>
            <SettingsRow title="Its agents could" sub={scopeSentence(link.scopes)} />
          </SettingsSection>
        </>
      ) : null}
    </SettingsScreen>
  );
}
