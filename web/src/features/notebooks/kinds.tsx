// The kinds of page a notebook's New page menus offer (Pages.tsx, NewPage.tsx, Sections.tsx).
import type { ComponentChildren } from 'preact';
import { useFileTypes, type FileItem, type FileTypeDef } from '../../core/registry';
import { PAGE_KINDS } from './layer-model';

/** The file types that can be made as a page, in the order the menus show them. */
export function usePageKinds(): FileTypeDef[] {
  const types = useFileTypes();
  return PAGE_KINDS.map((kind) => types.find((type) => type.type === kind)).filter((type): type is FileTypeDef => !!type);
}

/** A drawing is made only in a notebook, so it has no entry (and no icon) in the Files tab's New menu. */
export const newPageIcon = (type: FileTypeDef): ComponentChildren => type.create?.[0]?.icon ?? type.icon({} as FileItem, 20);
