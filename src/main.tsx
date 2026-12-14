import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import 'katex/dist/katex.min.css';
import './ui/theme/tokens.css';
import './ui/theme/workbench.css';
import './ui/theme/controls.css';
import './ui/theme/legacySegmented.css';
import './ui/theme/landing.css';
import './ui/theme/tablesAndInputs.css';
import './ui/theme/multiDoseInputs.css';
import './ui/theme/observationsPane.css';
import './ui/theme/plots.css';
import './ui/theme/nca.css';
import './ui/theme/modeling.css';
import './ui/theme/schematic.css';
import './ui/theme/clinicalDosing.css';
import './ui/theme/mmClinicalDosing.css';
import './ui/theme/derivationTrace.css';
import './ui/theme/print.css';
import './ui/theme/motion.css';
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
