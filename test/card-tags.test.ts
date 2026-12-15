// Tags on items (D82): a plain list's items, a to-do's items and a project's cards take the
// profile's tags (type `card`); boards and Today give each card its own tags.
import { describe, expect, it } from 'vitest';
import { call, tool, toolError } from './helpers';

let n = 0;
async function fresh() {
  const m = await call('POST', '/modes', { label: `Card tags ${++n} ${Math.random().toString(36).slice(2, 6)}` });
  return { mode: m.id as string };
}
const cardsOf = (columns: { cards: any[] }[]) => columns.flatMap((c) => c.cards);
const tagNames = (card: { tags?: { name: string }[] }) => card.tags?.map((t) => t.name);

describe('tags on items', () => {
  it('tags a plain list’s item, a to-do’s item and a project’s card, and boards and Today show them', async () => {
    const m = await fresh();
    const { day } = await call('GET', '/today', undefined, m);
    const books = await call('POST', '/lists', { name: 'Books', kind: 'list' }, m);
    const chores = await call('POST', '/lists', { name: 'Chores', kind: 'todo' }, m);
    const garden = await call('POST', '/projects', { name: 'Garden' }, m);
    const book = await call('POST', '/tasks', { title: 'Dune', list_id: books.id }, m);
    const chore = await call('POST', '/tasks', { title: 'Sweep', list_id: chores.id, day }, m);
    const card = await call('POST', '/tasks', { title: 'Mow', project_id: garden.id, day }, m);

    expect(tagNames(await call('POST', '/tags/set', { type: 'card', id: book.id, add: ['Sci-fi', 'Lent out'] }, m))).toEqual(['Lent out', 'Sci-fi']);
    await call('POST', '/tags/set', { type: 'card', id: chore.id, add: ['Home'] }, m);
    // A project's card has only its own tags: no automatic project tag.
    expect(tagNames(await call('POST', '/tags/set', { type: 'card', id: card.id, add: ['Home'] }, m))).toEqual(['Home']);

    const bookCard = cardsOf((await call('GET', `/lists/${books.id}/full`, undefined, m)).columns).find((c) => c.id === book.id);
    expect(tagNames(bookCard)).toEqual(['Lent out', 'Sci-fi']);
    const projectCards = cardsOf((await call('GET', `/projects/${garden.id}/full`, undefined, m)).columns);
    expect(tagNames(projectCards.find((c) => c.id === card.id))).toEqual(['Home']);

    const today = await call('GET', '/today', undefined, m);
    expect(tagNames(today.todos.find((t: any) => t.id === chore.id))).toEqual(['Home']);
    expect(tagNames(today.cards.find((c: any) => c.id === card.id))).toEqual(['Home']);
    // Untagged items get an empty list.
    const plain = await call('POST', '/tasks', { title: 'Weed', project_id: garden.id }, m);
    expect(cardsOf((await call('GET', `/projects/${garden.id}/full`, undefined, m)).columns).find((c) => c.id === plain.id).tags).toEqual([]);
    // Items count towards a tag's count.
    expect((await call('GET', '/tags', undefined, m)).find((t: any) => t.name === 'Home').count).toBe(2);
  });

  it('removes an item’s tags with the item, and Undo brings them back', async () => {
    const m = await fresh();
    const books = await call('POST', '/lists', { name: 'Books', kind: 'list' }, m);
    const book = await call('POST', '/tasks', { title: 'Dune', list_id: books.id }, m);
    await call('POST', '/tags/set', { type: 'card', id: book.id, add: ['Sci-fi'] }, m);
    await call('DELETE', `/tasks/${book.id}`, undefined, m);
    expect((await call('GET', '/tags', undefined, m)).find((t: any) => t.name === 'Sci-fi').count).toBe(0);
    await call('POST', '/undo', {}, m);
    const back = cardsOf((await call('GET', `/lists/${books.id}/full`, undefined, m)).columns).find((c) => c.id === book.id);
    expect(tagNames(back)).toEqual(['Sci-fi']);
  });

  it('lets Claude tag and untag an item, and get_board shows the tags', async () => {
    const m = await fresh();
    const chores = await call('POST', '/lists', { name: 'Chores', kind: 'todo' }, m);
    const chore = await call('POST', '/tasks', { title: 'Sweep', list_id: chores.id }, m);
    expect(tagNames(await tool('tag_file', { type: 'card', id: chore.id, tags: ['Home', 'Quick'], mode: m.mode }))).toEqual(['Home', 'Quick']);
    expect(tagNames(await tool('untag_file', { type: 'card', id: chore.id, tags: ['Quick'], mode: m.mode }))).toEqual(['Home']);
    expect(tagNames(cardsOf(await tool('get_board', { list_id: chores.id, mode: m.mode })).find((c) => c.id === chore.id))).toEqual(['Home']);
    expect(await toolError('tag_file', { type: 'card', id: 'no-such-card', tags: ['Home'], mode: m.mode })).toBeTruthy();
  });

  it('leaves tags off items while the flag is off', async () => {
    const m = await fresh();
    const books = await call('POST', '/lists', { name: 'Books', kind: 'list' }, m);
    const book = await call('POST', '/tasks', { title: 'Dune', list_id: books.id }, m);
    await call('POST', '/tags/set', { type: 'card', id: book.id, add: ['Sci-fi'] }, m);
    await call('PUT', '/features/tags', { enabled: false }, m);
    const hidden = cardsOf((await call('GET', `/lists/${books.id}/full`, undefined, m)).columns).find((c) => c.id === book.id);
    expect(hidden.tags).toBeUndefined();
    await call('PUT', '/features/tags', { enabled: true }, m);
  });
});
