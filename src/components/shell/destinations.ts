import type { IconName } from '../../ui';

/** the five destinations (decisions §۱۷۶), once: the sidebar, the rail, the phone's bar and the frame drawn while a space loads all read this */
const PLACES = { home: 'House', notes: 'StickyNote', thinking: 'Thought', context: 'BookOpen', assets: 'Package' } as const satisfies Record<string, IconName>;
export type Destination = keyof typeof PLACES;
export const DESTINATION_FA: Record<Destination, string> = { home: 'خانه', notes: 'یادداشت', thinking: 'فکر', context: 'مبنا', assets: 'خروجی‌ها' };
export const DESTINATIONS = (Object.keys(PLACES) as Destination[]).map((id) => ({ id, icon: PLACES[id] }));

/** the frozen workshop opens over «خروجی‌ها»; every other page is its own */
export const destinationOf = (tab: string): string => (tab === 'workstreams' ? 'assets' : tab);
