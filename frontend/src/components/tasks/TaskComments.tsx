import { MessageSquare, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { commentsApi } from "@/api/endpoints";
import { errorMessage } from "@/api/errors";
import type { Comment } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { Avatar } from "@/components/ui/Display";
import { Skeleton } from "@/components/ui/Spinner";
import { relativeTime } from "@/lib/format";
import { useAppSelector, useOrgId, useToast } from "@/store/hooks";

const MAX_LENGTH = 10_000;

/**
 * A task's comment thread. Posting notifies the assignee, reporter and earlier
 * commenters; a comment pushed by someone else while this is open appears live.
 */
export function TaskComments({ taskId, readOnly }: { taskId: string; readOnly: boolean }) {
  const orgId = useOrgId();
  const toast = useToast();
  const me = useAppSelector((s) => s.auth.user);
  const lastReceived = useAppSelector((s) => s.notifications.lastReceived);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [body, setBody] = useState("");
  const [posting, setPosting] = useState(false);
  const listEnd = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      setComments((await commentsApi.list(orgId, taskId)).items);
    } catch (err) {
      toast("error", errorMessage(err));
      setComments((c) => c ?? []);
    }
  }, [orgId, taskId, toast]);

  useEffect(() => {
    setComments(null);
    void load();
  }, [load]);

  // Someone else commented on this task while it's open.
  useEffect(() => {
    if (lastReceived?.type === "task_commented" && lastReceived.task_id === taskId) void load();
  }, [lastReceived, taskId, load]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const text = body.trim();
    if (!text || posting) return;
    setPosting(true);
    try {
      const created = await commentsApi.create(orgId, taskId, text);
      setComments((c) => [...(c ?? []), created]);
      setBody("");
      requestAnimationFrame(() => listEnd.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    } catch (err) {
      toast("error", errorMessage(err));
    } finally {
      setPosting(false);
    }
  }

  async function remove(comment: Comment) {
    const previous = comments;
    setComments((c) => c?.filter((x) => x.id !== comment.id) ?? null);
    try {
      await commentsApi.remove(orgId, comment.id);
    } catch (err) {
      setComments(previous);
      toast("error", errorMessage(err));
    }
  }

  return (
    <section aria-labelledby="comments-heading" className="border-t border-slate-100 px-5 py-5">
      <h3 id="comments-heading" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <MessageSquare className="size-4 text-slate-400" />
        Comments
        {comments && comments.length > 0 && <span className="rounded-full bg-slate-100 px-1.5 text-xs font-medium text-slate-600">{comments.length}</span>}
      </h3>

      <div className="mt-4 space-y-4">
        {comments === null ? (
          <>
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </>
        ) : comments.length === 0 ? (
          <p className="text-sm text-slate-500">No comments yet.{!readOnly && " Start the conversation below."}</p>
        ) : (
          comments.map((c) => {
            const name = c.author?.full_name ?? "Deleted user";
            const mine = c.author?.id === me?.id;
            return (
              <article key={c.id} className="group flex gap-3">
                <Avatar name={name} seed={c.author?.id ?? c.id} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-semibold text-slate-900">{mine ? "You" : name}</span>
                    <time dateTime={c.created_at} title={new Date(c.created_at).toLocaleString()} className="text-xs text-slate-400">
                      {relativeTime(c.created_at)}
                    </time>
                    {mine && !readOnly && (
                      <button
                        type="button"
                        onClick={() => void remove(c)}
                        aria-label="Delete comment"
                        title="Delete comment"
                        className="ml-auto rounded p-1 text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm break-words whitespace-pre-wrap text-slate-700">{c.body}</p>
                </div>
              </article>
            );
          })
        )}
        <div ref={listEnd} />
      </div>

      {!readOnly && me && (
        <form onSubmit={submit} className="mt-5 flex gap-3">
          <Avatar name={me.full_name} seed={me.id} size="sm" />
          <div className="flex-1">
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
              }}
              rows={3}
              maxLength={MAX_LENGTH}
              placeholder="Add a comment…"
              aria-label="Add a comment"
              className="block w-full resize-y rounded-lg border-0 px-3 py-2 text-sm text-slate-900 shadow-sm ring-1 ring-slate-300 ring-inset placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-600"
            />
            <div className="mt-2 flex items-center justify-between">
              <span className="text-xs text-slate-400">⌘/Ctrl + Enter to send</span>
              <Button type="submit" size="sm" loading={posting} disabled={!body.trim()}>
                Comment
              </Button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
