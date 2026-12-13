import { facingOf } from '../project/facing';
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { useGameMap } from './useGameMap';
import type { CostumeAsset, SoundAsset } from '../project/types';
import { Icon, Key } from './Keys';
import { ProjectStyleKnob } from './StyleKnob';

let playing: HTMLAudioElement | null = null;

/** The picked character, up close (in the panel under the stage): what it does, its drawings and its sounds, and a way to look inside it. */
export function CharacterSheet() {
  const project = useStore((s) => s.project);
  const aim = useStore((s) => s.aim);
  const setAim = useStore((s) => s.setAim);
  const setInspect = useStore((s) => s.setInspect);
  const [sound, setSound] = useState<string | null>(null);
  const map = useGameMap();
  const c = useMemo(() => (aim ? map.find((x) => x.name === aim) : undefined), [map, aim]);

  useEffect(() => () => void playing?.pause(), []);
  useEffect(() => {
    playing?.pause();
    setSound(null);
  }, [aim]);

  if (!c) return null;
  const own = c.own && !c.world ? project.sprites.find((s) => s.id === c.id) : undefined;
  const actor = !c.world && project.mode === '2d' && project.compiled?.runtime !== 'canvas'
    ? own ?? project.compiled?.sprites.find(s => s.id === c.id) : undefined;
  const assets = (project.compiled?.assets ?? []).filter((a) => a.targetId === (c.world ? project.stage.id : c.id));
  const drawn = assets.filter((a) => a.kind === 'image') as CostumeAsset[];
  // The world's scenes: the backdrops its builds drew (else the stage's own).
  const costumes: CostumeAsset[] = own ? own.costumes : c.world && !drawn.length ? project.stage.costumes : drawn;
  const sounds: SoundAsset[] = own ? own.sounds : (assets.filter((a) => a.kind === 'sound') as SoundAsset[]);
  const current = own ? own.costumes[own.currentCostume]?.id : costumes[0]?.id;

  const play = (s: SoundAsset) => {
    playing?.pause();
    if (sound === s.id) {
      setSound(null);
      return;
    }
    playing = new Audio(s.dataUrl);
    playing.onended = () => setSound(null);
    void playing.play().catch(() => setSound(null));
    setSound(s.id);
  };
  const lookInside = () => setInspect(c.name);
  return (
    <div className="sheet" aria-label={`${c.name}, up close`}>
      <div className="sheet-head">
        <span className={`sheet-disc ${c.world ? 'world' : ''}`}>{c.picture ? <img src={c.picture} alt="" draggable={false} /> : null}</span>
        <span className="sheet-names" title={c.description || undefined}>
          <span className="sheet-name">{c.name}</span>
          {c.role && <span className="sheet-role">{c.role}</span>}
        </span>
        <Key small className="sheet-look-inside" title={c.world ? "The world's blocks and rules" : `${c.name}'s blocks and rules`} onClick={lookInside}>
          <Icon name="blocks" size={16} />
          Look inside
        </Key>
        <Key small icon className="sheet-close" aria-label={`Let go of ${c.name}`} title="Let go (Esc)" onClick={() => setAim(null)}>
          <Icon name="x" size={16} />
        </Key>
      </div>
      {actor && <label className="sheet-facing">Facing
        <select value={actor.facing ?? ''} onChange={event => {
          const facing = facingOf(event.target.value);
          useStore.getState().update(p => {
            const target = p.sprites.find(s => s.id === actor.id) ?? p.compiled?.sprites.find(s => s.id === actor.id);
            if (target) target.facing = facing;
          });
        }}>
          <option value="">Use game code</option>
          <option value="horizontal">Left or right</option>
          <option value="travel">Direction of travel</option>
          <option value="aim">Aim independently</option>
          <option value="none">None</option>
        </select>
      </label>}
      {c.does.length > 0 && (
        <div className="sheet-chips">
          {c.does.map((d) => (
            <span key={d} className="sheet-chip">
              {d}
            </span>
          ))}
        </div>
      )}
      {c.world && (
        <div className="sheet-style">
          <span className="sheet-label">Art style</span>
          <ProjectStyleKnob />
        </div>
      )}
      <div className="sheet-body">
        {costumes.length > 0 && (
          <div className="sheet-part">
            <div className="sheet-label">
              {c.world ? 'Scenes' : 'Looks'} <span className="sheet-count">{costumes.length}</span>
            </div>
            <div className="sheet-looks">
              {costumes.slice(0, 12).map((k) => (
                <figure key={k.id} className={`sheet-look ${k.id === current ? 'current' : ''}`} title={k.name}>
                  <span className="sheet-look-pic">
                    <img src={k.dataUrl} alt="" draggable={false} />
                  </span>
                  <figcaption>{k.name}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        )}
        {sounds.length > 0 && (
          <div className="sheet-part">
            <div className="sheet-label">
              Sounds <span className="sheet-count">{sounds.length}</span>
            </div>
            <ul className="sheet-sounds">
              {sounds.slice(0, 10).map((s) => (
                <li key={s.id}>
                  <Key small icon aria-label={sound === s.id ? `Stop ${s.name}` : `Play ${s.name}`} aria-pressed={sound === s.id} onClick={() => play(s)}>
                    <Icon name={sound === s.id ? 'stop' : 'play'} size={16} />
                  </Key>
                  <span className="sheet-sound-name">{s.name}</span>
                  {s.duration > 0 && <span className="sheet-sound-time">{s.duration < 10 ? s.duration.toFixed(1) : Math.round(s.duration)} s</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
