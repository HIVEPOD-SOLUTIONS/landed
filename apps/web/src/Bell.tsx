import { useEffect, useRef, useState } from "react";
import { NavIcon } from "./icons";
import { isUnread, relativeTime, useInbox, type InboxItem, type InboxView } from "./inbox";

/** The current time in milliseconds, refreshed every half minute so "5 min ago" stays true. */
export function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** One notification, as a link to the check it is about. Opening it marks it read. */
export function NotificationItem({ item, inbox, now, onOpen }: { item: InboxItem; inbox: InboxView; now: number; onOpen?: () => void }) {
  const unread = isUnread(item.id, inbox.read);
  return (
    <li>
      <a
        className={`notif${unread ? " unread" : ""}`}
        href={item.url}
        data-testid={`notif-${item.id}`}
        data-kind={item.kind}
        data-unread={unread}
        onClick={() => {
          inbox.markRead(item.id);
          onOpen?.();
        }}
      >
        <span className="notif-dot" aria-hidden="true" />
        <span className="notif-main">
          <span className="notif-title">
            {item.title}
            {unread && <span className="sr-only"> (unread)</span>}
          </span>
          <span className="notif-body">{item.body}</span>
          <span className="notif-time">{relativeTime(item.at, now)}</span>
        </span>
      </a>
    </li>
  );
}

export const EMPTY_TEXT = "Nothing yet. You will see here when you are picked for a check, when an answer is ready, and when you are paid or charged.";

/**
 * The bell in the top bar: how many notifications are unread, and the latest few in a small panel. It works with or without push:
 * push reaches you when this page is closed; the bell is what is waiting for you when you open it.
 */
export function Bell({ account }: { account: string }) {
  const inbox = useInbox(account);
  const now = useMinute();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // Close on a click anywhere else, and on Escape (which hands focus back to the bell).
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  // The panel belongs to the page it was opened on.
  useEffect(() => {
    const close = () => setOpen(false);
    addEventListener("hashchange", close);
    return () => removeEventListener("hashchange", close);
  }, []);
  // A background tab still shows the count.
  useEffect(() => {
    document.title = inbox.unread > 0 ? `(${inbox.unread > 9 ? "9+" : inbox.unread}) Landed` : "Landed";
    return () => {
      document.title = "Landed";
    };
  }, [inbox.unread]);

  const count = inbox.unread > 9 ? "9+" : String(inbox.unread);
  const recent = inbox.items.slice(0, 8);

  return (
    <div className="bell" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="icon-btn bell-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="bell-panel"
        aria-label={inbox.unread > 0 ? `Notifications, ${inbox.unread} unread` : "Notifications"}
        title="Notifications"
        data-testid="bell"
        onClick={() => setOpen((o) => !o)}
      >
        {NavIcon.bell()}
        {inbox.unread > 0 && (
          <span className="bell-badge" data-testid="bell-count" aria-hidden="true">
            {count}
          </span>
        )}
      </button>

      {open && (
        <div id="bell-panel" className="bell-panel" role="dialog" aria-label="Notifications" data-testid="bell-panel">
          <div className="bell-head">
            <span className="row-title">Notifications</span>
            <button type="button" className="text-action" onClick={inbox.markAllRead} disabled={inbox.unread === 0} data-testid="bell-mark-all">
              Mark all as read
            </button>
          </div>
          {inbox.error && inbox.items.length === 0 ? (
            <p className="bell-empty">Notifications could not be loaded just now. This keeps trying by itself.</p>
          ) : !inbox.loaded ? (
            <p className="bell-empty">Loading…</p>
          ) : recent.length === 0 ? (
            <p className="bell-empty" data-testid="bell-empty">{EMPTY_TEXT}</p>
          ) : (
            <ul className="notif-list">
              {recent.map((i) => (
                <NotificationItem key={i.id} item={i} inbox={inbox} now={now} onOpen={() => setOpen(false)} />
              ))}
            </ul>
          )}
          <div className="bell-foot">
            <a className="text-action" href="#/notifications" onClick={() => setOpen(false)}>
              See all, and set up alerts for when this page is closed
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
