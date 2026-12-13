import { fault, startEvents, stopRecording, traceBuild, track } from './telemetry';
import { eventCode } from './diagnostics';
import { useStore } from './store';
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
startEvents();
useStore.subscribe((s, prev) => {
  if (s.projectLoads !== prev.projectLoads) {
    if (s.project.id !== prev.project.id) stopRecording();
    traceBuild();
    track('project', s.projectLoads);
    track(s.project.mode);
  }
  if (s.home !== prev.home) track(s.home ? 'home' : 'map');
  if (s.dialog !== prev.dialog && s.dialog) track(eventCode(s.dialog) ? s.dialog : 'dialog');
  if (s.run.state !== prev.run.state) track(s.run.state);
  if (s.run.errors.length > prev.run.errors.length) {
    const e = s.run.errors.at(-1)!;
    fault(e.message, e.line);
  }
  const stage = s.compile.progress?.stage;
  if (stage !== prev.compile.progress?.stage && eventCode(stage)) track(stage);
});
window.addEventListener('amble-recording-error', () => useStore.getState().notify('Part of the diagnostic recording could not be sent.', 'error'));
void refreshChatGpt();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
