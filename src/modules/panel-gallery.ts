// The Panel gallery (DECISIONS D72): a page at #/panels that shows every panel the web app has, in
// every version, with made-up example data, and drawn copies of the Android widgets. Browser only
// (web/src/features/panel-gallery/); the page never reads the profile's data or sends a change, so
// this module only declares the flag.

import type { Module } from '../core/registry';

export const PANEL_GALLERY_FLAG = 'panel-gallery';

export const panelGalleryModule: Module = {
  id: 'panel-gallery',
  description: 'The Panel gallery: every panel in every version with example data (browser only; no routes or tools).',
  features: [
    {
      id: PANEL_GALLERY_FLAG,
      label: 'Panel gallery',
      description:
        'A page (Settings → Panel gallery, or #/panels) that shows every panel the app has, full, small, compact and as a pill, filled with made-up example data, and pictures of the Android widgets. Nothing you do there is saved. Off: no page and no link.',
      default: true,
    },
  ],
};
