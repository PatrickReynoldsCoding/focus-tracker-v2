// The Panel gallery (DECISIONS D72): Add panel's Browse panel types, and a page at #/panels that shows
// every type of panel the web app has, in every version, with made-up example data, and drawn copies
// of the Android widgets. Browser only
// (web/src/features/panel-gallery/); the page never reads the profile's data or sends a change, so
// this module only declares the flag.

import type { Module } from '../core/registry';

export const PANEL_GALLERY_FLAG = 'panel-gallery';

export const panelGalleryModule: Module = {
  id: 'panel-gallery',
  description: 'The Panel gallery: Add panel’s Browse panel types and #/panels, every type of panel with example data (browser only; no routes or tools).',
  features: [
    {
      id: PANEL_GALLERY_FLAG,
      label: 'Panel gallery',
      description:
        'Add panel’s “Browse panel types” tab: every type of panel that can go on the page, with a live preview in made-up example data; a click adds it. Also the page #/panels (by its address): every type of panel in every version, and pictures of the Android widgets. Nothing you do in a preview or on that page is saved. Off: no tab and no page.',
      default: true,
    },
  ],
};
