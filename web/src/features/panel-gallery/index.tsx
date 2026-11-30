// The Panel gallery (DECISIONS D72, flag `panel-gallery`). Two ways in:
// - Add panel's "Browse panel types" tab (Browse.tsx): the types of panel that can go on the page
//   (Today, a project, the Desktop page), with live previews; a click adds one.
// - #/panels, by its address: every type of panel, each once, in every version, and HTML copies of the
//   Android widgets (Gallery.tsx, widgets.tsx).
// The list comes from the registry (catalogue.ts), so a new grid panel or place shows up with no change
// here. The gallery page runs in gallery mode (sandbox.ts): nothing it does reaches the server, the
// offline queue or this device's saved copies, so the address is loaded afresh on the way in and on the
// way out. Browse's previews are that page in an <iframe>, so the page around them keeps the real data.

import { registerAddPanelView, registerRoute } from '../../core/registry';
import { BrowseTypes } from './Browse';
import { GalleryPage } from './Gallery';
import { GALLERY_PATH, onGalleryPage, startGalleryMode } from './sandbox';
import './gallery.css';
import './browse.css';

export const FLAG = 'panel-gallery';

const inGallery = onGalleryPage();
if (inGallery) startGalleryMode();
// Crossing into or out of the gallery loads the app again, in the other mode.
window.addEventListener('hashchange', () => {
  if (onGalleryPage() !== inGallery) location.reload();
});

registerRoute({ id: 'panel-gallery', prefix: GALLERY_PATH, tab: 'settings', feature: FLAG, bare: true, render: () => <GalleryPage /> });

registerAddPanelView({ id: 'browse-types', label: 'Browse panel types', order: 10, feature: FLAG, component: BrowseTypes });
