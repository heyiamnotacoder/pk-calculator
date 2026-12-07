import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './ui/theme/tokens.css';
import './ui/theme/workbench.css';
import './ui/theme/nca.css';
import './ui/theme/modeling.css';
import './ui/theme/clinicalDosing.css';
import './ui/theme/mmClinicalDosing.css';
import './ui/theme/derivationTrace.css';
import './ui/theme/print.css';
import { App } from './ui/App';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found.');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
