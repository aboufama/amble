import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { refreshChatGpt } from './actions';
import '@fontsource-variable/inter';
import '@fontsource-variable/caveat';
import './theme.css';
import './styles.css';
import './editor.css';
import './surfaces.css';
import './round.css';

// Is "Sign in with ChatGPT" available (only when Amble runs on your computer)?
void refreshChatGpt();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
