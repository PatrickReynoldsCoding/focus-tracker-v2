// Notebooks (DECISIONS D79, flag `notebooks`): a notebook is a folder of kind notebook whose files
// are its pages. On Files it is drawn as a small cover and New makes one; the Notebooks chip shows
// every notebook on a desk, stacks fanning out. A project's page has a shelf of its notebooks.
// #/nb/<id> is the open notebook, drawn alone (Book.tsx).
import { registerFileAddon, registerFilesView, registerFolderKind, registerPanel, registerRoute } from '../../core/registry';
import { MiniCover } from './Cover';
import { NotebookDesk } from './Desk';
import { BookPage } from './Book';
import { InNotebook, NotebookField } from './InNotebook';
import { coverOf, FLAG, KIND } from './model';
import { NotebookDialog } from './NotebookDialog';
import { ShelfPanel } from './Shelf';
import './drawings';

registerFolderKind({
  id: KIND,
  feature: FLAG,
  icon: (f, size) => <MiniCover {...coverOf(f)} size={size ?? 24} />,
  href: (f) => `#/nb/${f.id}`,
  sub: () => 'Notebook',
  create: {
    id: 'notebook',
    label: 'Notebook',
    icon: <MiniCover color="green" material="cloth" size={20} />,
    order: 5,
    dialog: ({ folderId, onClose }) => <NotebookDialog folderId={folderId} onClose={onClose} />,
  },
});

// On a file's own page, next to its project: the notebook it is a page of, opening it there (D87), or a button to add it to one (D112).
registerFileAddon({ id: 'in-notebook', order: 5, feature: FLAG, header: InNotebook, field: NotebookField });

registerFilesView({ id: 'notebooks', label: 'Notebooks', order: 90, feature: FLAG, component: NotebookDesk });

registerPanel('project', {
  id: 'notebooks',
  feature: FLAG,
  icon: '▥',
  title: 'Notebooks',
  description: 'A shelf of the project’s notebooks, and any others you put on it.',
  drawnBy: 'notebooks/Shelf.tsx#ShelfPanel',
  order: 38,
  render: ({ project }) => <ShelfPanel projectId={project.id} />,
  small: ({ project }) => <ShelfPanel projectId={project.id} small />,
});

registerRoute({ id: 'notebook', prefix: '/nb', tab: 'files', feature: FLAG, bare: true, render: ({ params }) => <BookPage params={params} /> });
