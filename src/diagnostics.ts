// Only fixed event codes and numeric measurements are accepted without recording.
// No browser identifier survives a reload.
export const events = [
  'new-2d','edit-2d','new-3d','edit-3d',
  'mouse-denied','mouse-locked','mouse-released',
  'open','home','project','map','stage','menu','dialog','button','field','submit','change','shortcut','input','pointer',
  'new','idea','world','look','wish','select','play','restart','stop','fullscreen','exit','sound','problems','repair','auto-repair','repair-skipped','expansion-accepted','expansion-declined',
  'running','loading','paused','stopped','idle','start','done','error','cancelled','retry','version','saved','restore','login','logout','backup',
  'share','unpublish','visibility','remix','delete','like','report','copy','refresh','open-game','load','model','response','request',
  'preparing','thinking','writing','assets','checking','repairing','mended','2d','3d','network','failed','hidden','visible',
  'online','offline','focus','blur','page-hide','page-show','resource-error','long-task','paint','dropped',
  'save-retry','save-failed','version-failed','hub-http','account-http','config-http','motion-problems','trial-2d','trial-3d','trial-timeout','trial-errors','trial-warnings',
  'shadow-fallback','repair response','trial repair failed','trial remaining','page warnings','warning repair failed','written ahead',
  'TypeError','ReferenceError','SyntaxError','RangeError','WebGL','runtime','unhandled','console-error','warn','record','end-recording',
] as const;
export type EventCode = typeof events[number];
export const eventCode = (s: unknown): s is EventCode => typeof s === 'string' && (events as readonly string[]).includes(s);
export const validSession = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{16}$/.test(s);
export const validBuild = (s: unknown): s is string => typeof s === 'string' && /^t[a-z0-9]{10,16}$/.test(s);
export const validVersion = (s: unknown): s is string => typeof s === 'string' && /^v[a-z0-9]{12}$/.test(s);
export const details = ['prompt','output','version','error','idea','event'] as const;
