// Sticky notes (V1-GAPS 38, D23, D62), flag 'stickies'. A project panel and a Today panel, both fixed
// (not in the grid), that draw a layer over the whole page (the page is the notes' frame: x is a
// percentage of its width) with its own buttons at the bottom right. On Today the notes belong to
// the profile (no project). The owner removed the "Sticky notes" panel (a card with the same two
// buttons, for the Add panel list) on 2026-11-29 (D72): sticky notes are a tool, not a panel.
import { registerPanel } from '../../core/registry';
import { StickyLayer } from './Stickies';
import './stickies.css';

registerPanel('project', { id: 'stickies', title: 'Sticky notes', fixed: 'top', order: 0, feature: 'stickies', render: ({ project }) => <StickyLayer key={project.id} projectId={project.id} /> });
registerPanel('today', { id: 'stickies', title: 'Sticky notes', fixed: 'top', order: 0, feature: 'stickies', render: () => <StickyLayer projectId={null} /> });
