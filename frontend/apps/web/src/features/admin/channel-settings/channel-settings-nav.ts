export type ChannelSettingsNavItem = {
  id: string;
  label: string;
  href: string;
};

export const CHANNEL_EMAIL_NAV_ITEMS: readonly ChannelSettingsNavItem[] = [
  {
    id: "transactional-email",
    label: "Transactional Email",
    href: "/admin/channels/transactional-email",
  },
  {
    id: "marketing-email",
    label: "Marketing Email",
    href: "/admin/channels/marketing-email",
  },
  {
    id: "support-email",
    label: "Support Email",
    href: "/admin/channels/support-email",
  },
] as const;

/**
 * The email channels this deployment uses. Marketing Email shows only while
 * MARKETING_EMAIL_ENABLED is true (owner decision D12: no email campaigns at
 * launch, because the email provider sends only transactional mail).
 */
export function visibleChannelEmailNavItems(
  marketingEmailEnabled: boolean,
): ChannelSettingsNavItem[] {
  return CHANNEL_EMAIL_NAV_ITEMS.filter(
    (item) => item.id !== "marketing-email" || marketingEmailEnabled,
  );
}
