// The to-do dialog's Comments section: each comment with its time and ✕, oldest first, and a box to add one.
import { useState } from 'preact/hooks';
import { del, newId, optimistic, post } from '../../core/api';
import { Loading, Markdown, useData } from '../../core/ui';

type Comment = { id: string; body: string; created: string };

const writtenAt = (created: string) => new Date(created).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function CommentsSection({ taskId }: { taskId: string }) {
  const { data: comments, error, setData } = useData<Comment[]>(`/comments?task_id=${taskId}`);
  const [draft, setDraft] = useState('');
  if (!comments) return <Loading error={error} />;

  const addComment = () => {
    const body = draft.trim();
    if (!body) return;
    const id = newId();
    setDraft('');
    optimistic(
      () => {
        setData((thread) => [...thread, { id, body, created: new Date().toISOString() }]);
        return () => setData((thread) => thread.filter((c) => c.id !== id));
      },
      () => post('/comments', { id, task_id: taskId, body }),
    );
  };
  const deleteComment = (comment: Comment) =>
    optimistic(
      () => {
        setData((thread) => thread.filter((c) => c.id !== comment.id));
        return () => setData((thread) => [...thread, comment].sort((a, b) => a.created.localeCompare(b.created)));
      },
      () => del(`/comments/${comment.id}`),
      'Comment deleted',
    );

  return (
    <section class="comment-section" aria-label="Comments">
      <h3 class="comment-head">
        Comments {comments.length > 0 && <span class="muted small">{comments.length}</span>}
      </h3>
      <ul class="comment-items">
        {comments.map((comment) => (
          <li key={comment.id} class="comment-item">
            <div class="comment-meta">
              <time class="muted small" dateTime={comment.created}>
                {writtenAt(comment.created)}
              </time>
              <button class="icon small" aria-label={`Delete the comment from ${writtenAt(comment.created)}`} onClick={() => deleteComment(comment)}>
                ✕
              </button>
            </div>
            <Markdown text={comment.body} class="comment-body" />
          </li>
        ))}
      </ul>
      <div class="comment-add">
        <textarea
          rows={2}
          placeholder="Add a comment (Markdown). Ctrl or ⌘ + Enter adds it."
          value={draft}
          onInput={(e) => setDraft((e.target as HTMLTextAreaElement).value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              addComment();
            }
          }}
        />
        <button onClick={addComment} disabled={!draft.trim()}>
          Add comment
        </button>
      </div>
    </section>
  );
}
