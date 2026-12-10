import { describe, expect, it } from 'vitest';
import { joinSpoken, whyNotHeard } from '../src/components/dictationText';
import { tidyHeard } from '../src/speech/listen';

describe('talking instead of typing', () => {
  it('puts what was said after what was there, with a capital to start an empty box', () => {
    expect(joinSpoken('', ' a dog plays  hockey ', 600)).toBe('A dog plays hockey');
    expect(joinSpoken('A dog plays hockey ', 'against three cats', 600)).toBe('A dog plays hockey against three cats');
    // Nothing heard yet: the box stays as it was.
    expect(joinSpoken('Make it snow', '  ', 300)).toBe('Make it snow');
    // Never longer than the box takes.
    expect(joinSpoken('', 'make the dog faster and bigger', 12)).toBe('Make the dog');
  });

  it('says what to do when the microphone is refused or missing, and nothing when it just heard nothing', () => {
    expect(whyNotHeard('not-allowed')).toMatch(/microphone/);
    expect(whyNotHeard('audio-capture')).toMatch(/microphone/);
    expect(whyNotHeard('network')).toMatch(/type instead/);
    expect(whyNotHeard('network')).not.toMatch(/internet/);
    expect(whyNotHeard('no-speech')).toBeNull();
    expect(whyNotHeard('aborted')).toBeNull();
  });

  it("takes the model's stage directions out of what it heard", () => {
    expect(tidyHeard(' A dog plays hockey  against three cats. ')).toBe('A dog plays hockey against three cats.');
    expect(tidyHeard('[BLANK_AUDIO]')).toBe('');
    expect(tidyHeard('(music) Make it snow [laughs]')).toBe('Make it snow');
  });
});
