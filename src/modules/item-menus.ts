// Menus on a right click or a hold (D96) live in the browser (web/src/core/item-menu.ts, menu.tsx); this
// module only declares their flag.

import type { Module } from '../core/registry';

export const itemMenusModule: Module = {
  id: 'item-menus',
  description: 'Menus on a right click or a hold in the web app (browser only; no routes or tools).',
  features: [
    {
      id: 'item-menus',
      label: 'Right-click and hold menus',
      description:
        'Right-click (or hold, on a touch screen) a to-do, card, list item, project, file, resource, pill, section or column to open its menu. Holding and moving still drags. Off: only the ⋯ buttons open menus.',
      default: true,
    },
  ],
};
