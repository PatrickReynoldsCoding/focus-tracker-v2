// Notebooks (DECISIONS D79, flag `notebooks`): a notebook is a folder of kind notebook whose files
// are its pages. On Files it is drawn as a small cover and New makes one; the Notebooks chip shows
// every notebook on a desk, stacks fanning out.
import { registerFilesView, registerFolderKind } from '../../core/registry';
import { MiniCover } from './Cover';
import { NotebookDesk } from './Desk';
import { coverOf, FLAG, KIND, openNotebook } from './model';
import { NotebookDialog } from './NotebookDialog';

registerFolderKind({
  id: KIND,
  feature: FLAG,
  icon: (f, size) => <MiniCover {...coverOf(f)} size={size ?? 24} />,
  href: (f) => `#${openNotebook(f.id)}`,
  sub: () => 'Notebook',
  create: {
    id: 'notebook',
    label: 'Notebook',
    icon: <MiniCover color="green" material="cloth" size={20} />,
    order: 5,
    dialog: ({ folderId, onClose }) => <NotebookDialog folderId={folderId} onClose={onClose} />,
  },
});

registerFilesView({ id: 'notebooks', label: 'Notebooks', order: 90, feature: FLAG, component: NotebookDesk });
