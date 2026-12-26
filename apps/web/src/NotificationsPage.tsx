import type { Info } from "./api";
import { EMPTY_TEXT, NotificationItem, useMinute } from "./Bell";
import { useInbox } from "./inbox";
import { Notifications } from "./Notifications";
import type { Session } from "./session";
import { Badge, Notice, Skeleton } from "./ui";

/** Everything this account was told (the bell shows only the latest few), and the switch for push alerts when this page is closed. */
export function NotificationsPage({ info, session }: { info: Info | null; session: Session }) {
  const inbox = useInbox(session.account);
  const now = useMinute();

  return (
    <>
      <section className="panel stack-16" aria-labelledby="inbox-h" data-testid="inbox-panel">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h2 id="inbox-h" className="section-heading">Recent</h2>
          <span className="actions">
            {inbox.unread > 0 && <Badge tone="blue">{inbox.unread} unread</Badge>}
            <button type="button" className="btn btn-ghost btn-compact" onClick={inbox.markAllRead} disabled={inbox.unread === 0} data-testid="inbox-mark-all">
              Mark all as read
            </button>
          </span>
        </div>
        {inbox.error && inbox.items.length === 0 ? (
          <Notice kind="warn">Notifications could not be loaded just now. This page keeps trying by itself.</Notice>
        ) : !inbox.loaded ? (
          <Skeleton lines={3} />
        ) : inbox.items.length === 0 ? (
          <p className="empty" data-testid="inbox-empty">{EMPTY_TEXT}</p>
        ) : (
          <ul className="notif-list" data-testid="inbox-list">
            {inbox.items.map((i) => (
              <NotificationItem key={i.id} item={i} inbox={inbox} now={now} />
            ))}
          </ul>
        )}
        <p className="caption">The last 50 are shown, and the server keeps a month of them. What you have read is remembered in this browser only.</p>
      </section>

      <Notifications info={info} session={session} />
    </>
  );
}
