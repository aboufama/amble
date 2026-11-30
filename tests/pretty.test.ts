import { describe, expect, it } from 'vitest';
import { prettyJs } from '../src/compiler/pretty';

const long = (s: string) => s + ' '.repeat(0) + `/*${'x'.repeat(170)}*/`;

describe('readable code for Look inside', () => {
  it('leaves code that already has lines alone', () => {
    expect(prettyJs('class A {\n  start() {}\n}')).toBe('class A {\n  start() {}\n}');
  });

  it('puts a statement on each line and indents blocks, keeping strings and for loops whole', () => {
    const code = long('class Wafer extends Sprite {start(){this.hide();this.say("a;{b}");}onSpawn(){for(let i=0;i<3;i++){this.x+=1;}if(a){b();}else{c();}}}');
    const out = prettyJs(code);
    expect(out).toContain('class Wafer extends Sprite {\n  start() {'.replace('start() {', 'start(){'));
    expect(out).toContain('    this.hide();\n    this.say("a;{b}");');
    expect(out).toContain('for(let i=0;i<3;i++){\n      this.x+=1;\n    }');
    expect(out).toContain('} else{\n      c();');
    expect(out.split('\n').every((l) => l.length < 200)).toBe(true);
  });
});
