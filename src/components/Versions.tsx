import { useStore } from '../store';
import { goToVersion } from '../games';
import { whenChanged } from '../project/myGames';

/** The game's versions, newest first: each change that built, with its stage and its words. Going back to one keeps the rest. */
export function Versions() {
  const versions = useStore((s) => s.versions);
  const at = useStore((s) => s.versionAt);
  const building = useStore((s) => s.compile.status === 'running');
  const built = useStore((s) => Boolean(s.project.compiled?.code.length));
  if (!versions.length)
    return built ? (
      <section className="versions empty" aria-label="Versions">
        <div className="versions-head">
          <span className="versions-title">Versions</span>
        </div>
        <p className="versions-empty">Every change you make shows up here. Click one to go back to it.</p>
      </section>
    ) : (
      <section className="versions empty" aria-label="Versions">
        <p className="versions-empty">No versions yet.</p>
      </section>
    );
  const now = Date.now();
  return (
    <section className="versions" aria-label="Versions">
      <div className="versions-head">
        <span className="versions-title">Versions</span>
        <span className="versions-count">{versions.length}</span>
      </div>
      <ol className="versions-list">
        {versions.map((v, i) => {
          const current = v.id === at;
          return (
            <li key={v.id}>
              <button
                className={`version ${current ? 'current' : ''}`}
                aria-current={current ? 'true' : undefined}
                disabled={building && !current}
                title={building && !current ? 'Wait for this change to finish' : current ? 'The game is at this version' : 'Go back to this version (the others stay)'}
                onClick={() => void goToVersion(v.id)}
              >
                <span className="version-thumb">{v.thumb ? <img src={v.thumb} alt="" draggable={false} /> : null}</span>
                <span className="version-text">
                  <span className="version-words">
                    {v.aim && <span className="version-aim">{v.aim}</span>}
                    {v.words}
                  </span>
                  <span className="version-when">{i === 0 ? 'Latest' : whenChanged(v.at, now)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
