// The gallery's list, from the registry as it is now (the full page and Add panel's Browse panel types read it).
import { allGridPlaces, allPanels, allPlaces, allSources } from '../../core/registry';
import { catalogue, panelTypes, type Entry, type PanelType } from './catalogue';
import { WIDGET_COPIES } from './widgets';

/** Every entry: grid panels, every kind of panel a source makes, the Android copies. */
export const galleryEntries = (): Entry[] => catalogue({ places: allPlaces, gridPlaces: allGridPlaces, panels: allPanels, sources: allSources }, WIDGET_COPIES);
/** Every type of panel: entries drawn by the same code are one card. */
export const galleryTypes = (): PanelType[] => panelTypes(galleryEntries());
