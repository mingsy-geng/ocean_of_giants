import { go } from '../../../present/ui/dom';
// The addresses the pages lead to. Every page is its own app, so what it runs with (the mods) has to travel
// in the address from one to the next: the main menu, the Chart Room and the 3D game all build their links here.

/** The mods this page runs with, as an address's tail ('' for none). */
export function modsTail(search: string = location.search): string {
  const m = new URLSearchParams(search).get('mods');

  return m ? `&mods=${encodeURIComponent(m)}` : '';
}

/** The main menu's address, the mods kept. */
export function menuAddress(search: string = location.search): string {
  const t = modsTail(search);

  return t ? `?${t.slice(1)}` : './';
}

/** Go to the main menu. */
export function toMenu(): void {
  go(menuAddress()); // in this page: the shell swaps the activity
}
