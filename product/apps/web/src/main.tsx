// The page's entry: the registry's one stylesheet and the app.
import '@humanctl/ui/styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { installNativeMenuGuard } from '@humanctl/ui/primitives/context-menu';

import { App } from './app';
import { startLife } from './lib/life';
import { startBlurs } from './lib/blur';

// The record of this load starts before anything else runs, so a page that stops early is still caught.
startLife(String(import.meta.env.VITE_HUMANCTL_BUILD ?? 'dev'));

const root = document.getElementById('root');
// Set up image previews before the first render (lib/blur.ts).
startBlurs();
// App chrome shows no browser menu; a field, a link and selected text keep it (primitives/context-menu.tsx).
installNativeMenuGuard();
if (root) createRoot(root).render(<StrictMode><App /></StrictMode>);
