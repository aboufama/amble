import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../store';
import { gameMap } from '../project/gameMap';
import { useGameMap } from './useGameMap';
import { isDisabled, oneLine, topBlocks } from '../compiler/serialize';
import { Icon, Key } from './Keys';
import { prettyJs } from '../compiler/pretty';

const KEYWORDS = new Set('async await break case catch class const continue default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield'.split(' '));

/** JavaScript, coloured: keywords, strings, numbers, comments, and the names of classes and calls. */
export function highlight(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\[\s\S]|[^`\\])*`|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const [text, comment, str, num, word] = m;
    let cls = '';
    if (comment) cls = 'tok-comment';
    else if (str) cls = 'tok-string';
    else if (num) cls = 'tok-number';
    else if (word && KEYWORDS.has(word)) cls = 'tok-keyword';
    else if (word && /^[A-Z]/.test(word)) cls = 'tok-type';
    else if (word && code[re.lastIndex] === '(') cls = 'tok-call';
    out.push(cls ? (
      <span key={i++} className={cls}>
        {text}
      </span>
    ) : text);
    last = re.lastIndex;
  }
  if (last < code.length) out.push(code.slice(last));
  return out;
}

/**
 * Look inside a character: the changes made to it, in the author's words, and the code Amble wrote
 * for it. Over the map; Escape or × closes it.
 */
export function CodeView() {
  const project = useStore((s) => s.project);
  const inspect = useStore((s) => s.inspect);
  const setInspect = useStore((s) => s.setInspect);
  const [tab, setTab] = useState<'rules' | 'code'>('rules');
  const [copied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const map = useGameMap();
  const c = useMemo(() => (inspect ? map.find((x) => x.name === inspect) : undefined), [map, inspect]);

  useEffect(() => {
    if (!inspect) return;
    setTab('rules');
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setInspect(null);
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [inspect, setInspect]);

  if (!c) return null;
  const targetId = c.world ? project.stage.id : c.id;
  // A page game is one page: that is the code of everything in it.
  const source = project.compiled?.page ?? prettyJs(project.compiled?.code.find((x) => x.targetId === targetId)?.source ?? '');
  // The changes made to it: the stage's rules that name it ("Fox: …"), or, for the world, the idea and the rest.
  const lines = topBlocks(project.stage.blocks)
    .filter((b) => !isDisabled(b) && (b.type === 'ga_rule' || (c.world && b.type === 'br_game')))
    .map((b) => ({ idea: b.type === 'br_game', text: oneLine(b.fields?.RULE ?? b.fields?.WHAT) }))
    .filter((r) => r.text);
  const named = new Set(gameMap(project).filter((x) => !x.world).map((x) => x.name));
  const rules = lines
    .filter((r) => (c.world ? r.idea || /^the world:/i.test(r.text) || ![...named].some((n) => r.text.startsWith(`${n}:`)) : r.text.startsWith(`${c.name}:`)))
    .map((r) => ({ ...r, text: r.text.replace(c.world ? /^the world:\s*/i : new RegExp(`^${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\s*`), '') }));
  const codeLines = source.split('\n');

  const copy = () => {
    void navigator.clipboard?.writeText(source).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <section className="codeview" role="dialog" aria-modal="false" aria-label={`Inside ${c.name}`}>
      <header className="codeview-head">
        <span className={`codeview-pic ${c.world ? 'world' : ''}`}>{c.picture ? <img src={c.picture} alt="" draggable={false} /> : null}</span>
        <div className="codeview-names">
          <span className="codeview-name">{c.name}</span>
          <span className="codeview-role">{c.role || (c.world ? 'the world' : 'character')}</span>
        </div>
        <div className="codeview-tabs" role="tablist" aria-label="What to show">
          <button role="tab" aria-selected={tab === 'rules'} className="codeview-tab" onClick={() => setTab('rules')}>
            Rules {rules.length > 0 && <span className="codeview-count">{rules.length}</span>}
          </button>
          <button role="tab" aria-selected={tab === 'code'} className="codeview-tab" onClick={() => setTab('code')}>
            Code
          </button>
        </div>
        <span className="codeview-space" />
        {tab === 'code' && source && (
          <Key small onClick={copy}>
            {copied ? 'Copied' : 'Copy'}
          </Key>
        )}
        <Key small icon ref={closeRef} className="codeview-close" aria-label="Close" title="Close (Esc)" onClick={() => setInspect(null)}>
          <Icon name="x" size={16} />
        </Key>
      </header>
      <div className="codeview-body" role="tabpanel">
        {tab === 'rules' ? (
          <div className="codeview-rules">
            {c.description && <p className="codeview-about">{c.description}</p>}
            {c.does.length > 0 && (
              <>
                <h3 className="codeview-label">What it does</h3>
                <ul className="codeview-list">
                  {c.does.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </>
            )}
            {c.meets.length > 0 && (
              <>
                <h3 className="codeview-label">When it meets</h3>
                <ul className="codeview-list">
                  {c.meets.map((m) => (
                    <li key={m.who}>
                      <b>{m.who}</b>
                      {m.then ? ` — ${m.then}` : ''}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3 className="codeview-label">Changes you made</h3>
            {rules.length ? (
              <ol className="codeview-list numbered">
                {rules.map((r, i) => (
                  <li key={i}>{r.idea ? <span className="codeview-idea">Idea</span> : null}{r.text}</li>
                ))}
              </ol>
            ) : (
              <p className="codeview-empty">None yet. Type a change below with {c.name} picked, and it shows up here.</p>
            )}
          </div>
        ) : source ? (
          <pre className="codeview-code" aria-label={`${c.name}'s code`}>
            <code>
              {codeLines.map((line, i) => (
                <span key={i} className="codeview-line">
                  <span className="codeview-ln" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span>{highlight(line)}</span>
                  {'\n'}
                </span>
              ))}
            </code>
          </pre>
        ) : (
          <p className="codeview-empty">No code yet: it is written when the game is built.</p>
        )}
      </div>
    </section>
  );
}
