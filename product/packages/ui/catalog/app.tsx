// The catalog page. Routes are query parameters so a shot can open one state alone:
//   /                              every item, by layer
//   /?item=post-card               every state of one item
//   /?item=post-card&state=default one state alone, as the shots take it
//   &theme=dark|light, &accent=yellow, &motion=reduce
import { useEffect, type ReactElement } from 'react';
import { entries } from './entries';
import type { CatalogEntry, CatalogState } from './types';

const q = new URLSearchParams(window.location.search);

function applyTheme(): void {
  const root = document.documentElement;
  const theme = q.get('theme');
  if (theme === 'dark' || theme === 'light') root.dataset.theme = theme;
  const accent = q.get('accent');
  if (accent) root.dataset.accent = accent;
}

function Frame({ entry, state, solo }: { entry: CatalogEntry; state: CatalogState; solo: boolean }): ReactElement {
  return (
    <section className="cat-state">
      {solo ? null : (
        <h3 className="cat-state-title">
          <a href={`?item=${entry.item}&state=${state.id}`}>{state.title}</a>
        </h3>
      )}
      <div className={`cat-frame cat-frame-${state.frame}${solo ? ' is-solo' : ''}`} data-shot={`${entry.item}/${state.id}`}>
        {state.render()}
      </div>
    </section>
  );
}

function Item({ entry, only }: { entry: CatalogEntry; only: string | null }): ReactElement {
  const states = only ? entry.states.filter((s) => s.id === only) : entry.states;
  const solo = Boolean(only);
  if (solo) {
    const s = states[0];
    return s ? <Frame entry={entry} state={s} solo /> : <p className="cat-missing">{`No state "${only ?? ''}" in ${entry.item}`}</p>;
  }
  return (
    <main className="cat-item">
      <p className="cat-crumb"><a href="./">Parts</a></p>
      <h1 className="cat-h1">{entry.item}</h1>
      <p className="cat-summary">{entry.summary}</p>
      <h2 className="cat-h2">Usage</h2>
      <pre className="cat-code">{entry.usage}</pre>
      <h2 className="cat-h2">Props</h2>
      <dl className="cat-props">
        {entry.props.map((p) => (
          <div key={p.name}>
            <dt><code>{p.name}</code> <span>{p.type}</span></dt>
            <dd>{p.description}</dd>
          </div>
        ))}
      </dl>
      {entry.reference.length ? (
        <>
          <h2 className="cat-h2">Reference screenshots</h2>
          <ul className="cat-ref">{entry.reference.map((r) => <li key={r}><code>{r}</code></li>)}</ul>
        </>
      ) : null}
      <h2 className="cat-h2">States</h2>
      {states.map((s) => <Frame key={s.id} entry={entry} state={s} solo={false} />)}
    </main>
  );
}

function Index(): ReactElement {
  const layers = ['tokens', 'motion', 'icons', 'lib', 'primitives', 'ios', 'blocks'];
  return (
    <main className="cat-item">
      <h1 className="cat-h1">humanctl parts</h1>
      <p className="cat-summary">{`${entries.length} items. Each opens on its own page with every state; add &theme=dark for dark.`}</p>
      {layers.map((layer) => {
        const list = entries.filter((e) => e.layer === layer);
        if (!list.length) return null;
        return (
          <section key={layer}>
            <h2 className="cat-h2">{layer}</h2>
            <ul className="cat-list">
              {list.map((e) => (
                <li key={e.entry.item}>
                  <a href={`?item=${e.entry.item}`}>{e.entry.item}</a>
                  <span>{e.entry.summary}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </main>
  );
}

export function CatalogApp(): ReactElement {
  useEffect(applyTheme, []);
  applyTheme();
  const item = q.get('item');
  if (!item) return <Index />;
  const found = entries.find((e) => e.entry.item === item);
  if (!found) return <p className="cat-missing">{`No item "${item}"`}</p>;
  return <Item entry={found.entry} only={q.get('state')} />;
}
