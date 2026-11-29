// The Panel gallery (DECISIONS D72, flag `panel-gallery`): #/panels shows every panel that can go on
// Today, the Desktop page or a project page, each once, in every version, with made-up example data (Gallery.tsx), and HTML copies of the Android widgets
// (widgets.tsx). The list comes from the registry (catalogue.ts), so a new grid panel or place shows up
// with no change here. The page runs in gallery mode (sandbox.ts): nothing it does reaches the
// server, the offline queue or this device's saved copies, so the address is loaded afresh on the
// way in and on the way out.

import { registerPanel, registerRoute } from '../../core/registry';
import { GalleryPage } from './Gallery';
import { GALLERY_PATH, onGalleryPage, startGalleryMode } from './sandbox';
import './gallery.css';

export const FLAG = 'panel-gallery';

const inGallery = onGalleryPage();
if (inGallery) startGalleryMode();
// Crossing into or out of the gallery loads the app again, in the other mode.
window.addEventListener('hashchange', () => {
  if (onGalleryPage() !== inGallery) location.reload();
});

registerRoute({ id: 'panel-gallery', prefix: GALLERY_PATH, tab: 'settings', feature: FLAG, bare: true, render: () => <GalleryPage /> });

function GalleryLink() {
  return (
    <section class="card">
      <h2>Panel gallery</h2>
      <p class="muted">Every panel you can put on Today, the Desktop page or a project page, in every version (full, small, compact, as a pill), filled with made-up example data, and pictures of the Android widgets. Nothing you do there is saved.</p>
      <a class="pg-open" href={`#${GALLERY_PATH}`}>
        Open the Panel gallery
      </a>
    </section>
  );
}

registerPanel('settings', { id: 'panel-gallery', order: 95, scope: 'device', feature: FLAG, icon: '🖼', summary: () => 'Every panel with example data', render: () => <GalleryLink /> });
