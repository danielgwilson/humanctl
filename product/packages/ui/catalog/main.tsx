import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/styles.css';
import './catalog.css';
import { CatalogApp } from './app';

const root = document.getElementById('root');
if (root) createRoot(root).render(<StrictMode><CatalogApp /></StrictMode>);
