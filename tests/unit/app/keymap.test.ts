import { describe, expect, it } from 'vitest';
import { KEYMAP, actionOf } from '../../../src/shell/input';

describe('the key map', () => {
  it('reads keys, chords and their fall-backs', () => {
    expect(actionOf({ key: ' ' })).toBe('play');
    expect(actionOf({ key: 'G' })).toBe('go');
    expect(actionOf({ key: 's', ctrlKey: true })).toBe('quickSave');
    expect(actionOf({ key: 's', metaKey: true })).toBe('quickSave');
    expect(actionOf({ key: 'R', shiftKey: true })).toBe('reveal');
    expect(actionOf({ key: 'r' })).toBe('report'); // (the report card)
    expect(actionOf({ key: 'q' })).toBeUndefined();
    expect(actionOf({ key: 'V', shiftKey: true })).toBe('prevVessel');
    expect(actionOf({ key: 'K', shiftKey: true })).toBe('wakeStyle');
    expect(actionOf({ key: 'k' })).toBe('wake');
    expect(actionOf({ key: 'G', shiftKey: true })).toBe('go');
    expect(actionOf({ key: 'w', ctrlKey: true })).toBeUndefined();
    expect(actionOf({ key: 'Tab' })).toBe('chart');
    expect(['1', '2', '3', '4', '5'].map((k) => actionOf({ key: k }))).toEqual([
      'speed1',
      'speed2',
      'speed3',
      'speed4',
      'speed5',
    ]);
  });
  it('remaps by data', () => {
    const map = { ...KEYMAP, x: 'go' };
    expect(actionOf({ key: 'x' }, map)).toBe('go');
  });
  // the fullest chord first: Ctrl+Shift+Z is Redo, not Ctrl+Z's Undo
  it('reads ctrl+shift chords before ctrl ones', () => {
    const map = { ...KEYMAP, 'ctrl+z': 'undo', 'ctrl+shift+z': 'redo' };

    expect(actionOf({ key: 'z', ctrlKey: true }, map)).toBe('undo');
    expect(actionOf({ key: 'Z', ctrlKey: true, shiftKey: true }, map)).toBe('redo');
    expect(actionOf({ key: 'Z', metaKey: true, shiftKey: true }, map)).toBe('redo');
  });
});
