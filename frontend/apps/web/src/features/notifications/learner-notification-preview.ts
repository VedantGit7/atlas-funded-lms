import type { InboxItem } from "./notifications-inbox-utils";

export type NotificationListResponse = {
  data: InboxItem[];
  page: { nextCursor: string | null; hasMore: boolean };
};

export const PREVIEW_LIMIT = 8;

export function countUnread(items: InboxItem[]): number {
  return items.filter((item) => !item.read).length;
}
