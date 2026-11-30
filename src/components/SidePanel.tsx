import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { useGameMap } from './useGameMap';
import { Versions } from './Versions';
import { CharacterSheet } from './CharacterSheet';
import { AskCard } from './StagePanel';

/**
 * Under the stage: the game's Versions and, with a character picked, its sheet, as two tabs. While a
 * game is being made, the questions for the player cover it. It never covers the map.
 */
export function SidePanel() {
  const aim = useStore((s) => s.aim);
  const count = useStore((s) => s.versions.length);
  const asking = useStore((s) => Boolean(s.ask && !s.ask.first && !s.ask.done && s.ask.questions?.length));
  const [tab, setTab] = useState<'versions' | 'character'>('versions');
  const map = useGameMap();
  const picture = useMemo(() => (aim ? map.find((c) => c.name === aim)?.picture : undefined), [aim, map]);
  // Picking a character shows its sheet; letting go goes back to Versions.
  useEffect(() => setTab(aim ? 'character' : 'versions'), [aim]);
  const showing = aim && tab === 'character' ? 'character' : 'versions';

  return (
    <section className={`side-panel ${asking ? 'asking' : ''}`}>
      <div className="side-tabs" role="tablist" aria-label="Versions and the picked character">
        <button role="tab" id="tab-versions" aria-controls="pane-side" aria-selected={showing === 'versions'} className="side-tab" onClick={() => setTab('versions')}>
          Versions {count > 0 && <span className="side-tab-count">{count}</span>}
        </button>
        {aim && (
          <button role="tab" id="tab-character" aria-controls="pane-side" aria-selected={showing === 'character'} className="side-tab side-tab-character" onClick={() => setTab('character')}>
            {picture ? <img src={picture} alt="" draggable={false} /> : <span className="side-tab-dot" aria-hidden="true" />}
            {aim}
          </button>
        )}
      </div>
      <div className="side-pane" id="pane-side" role="tabpanel" aria-labelledby={showing === 'character' ? 'tab-character' : 'tab-versions'} key={showing === 'character' ? `c:${aim}` : 'versions'}>
        {showing === 'character' ? <CharacterSheet /> : <Versions />}
      </div>
      {/* The questions while a game is made sit over the panel, right under the stage. */}
      <div className="side-ask">
        <AskCard />
      </div>
    </section>
  );
}
