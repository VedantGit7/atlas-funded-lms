/**
 * Courses and classes (QA review 2 H32, Stage 3.6; S3.6, S3.7): the learner
 * notification set. Settings used to list only certificates and security.
 */
export const LEARNING_NOTIFICATION_CATEGORIES = [
  "learning.enrolled",
  "learning.lesson_added",
  "live_class.reminder",
  "learning.work_graded",
  "learning.announcement",
  "learning.reward_coupon",
  "learning.batch_seat",
  "learning.result_reviewed",
] as const;

/** Certificates (tenant-scoped, per membership). */
export const PRODUCT_NOTIFICATION_CATEGORIES = [
  "certificate.issued",
  "certificate.revoked",
] as const;

/** Security alert emails (opt-out, default on). */
export const SECURITY_NOTIFICATION_CATEGORIES = [
  "security.password_changed",
  "security.email_changed",
  "security.phone_changed",
  "security.signin_method_linked",
  "security.signin_method_removed",
  "security.mfa_enabled",
  "security.mfa_disabled",
] as const;

export const NOTIFICATION_PREFERENCE_CATEGORIES = [
  ...LEARNING_NOTIFICATION_CATEGORIES,
  ...PRODUCT_NOTIFICATION_CATEGORIES,
  ...SECURITY_NOTIFICATION_CATEGORIES,
] as const;

export type NotificationPreferenceCategory = (typeof NOTIFICATION_PREFERENCE_CATEGORIES)[number];

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationPreferenceCategory, string> = {
  "learning.enrolled": "I'm enrolled in a course",
  "learning.lesson_added": "New lessons are added to my courses",
  "live_class.reminder": "A live class in my course is about to start",
  "learning.work_graded": "My answers are marked",
  "learning.announcement": "The academy posts an announcement",
  "learning.reward_coupon": "The academy sends me a reward code",
  "learning.batch_seat": "My request for a seat in a batch is answered",
  "learning.result_reviewed": "A result I shared for the results wall is reviewed",
  "certificate.issued": "A certificate is issued to me",
  "certificate.revoked": "A certificate of mine is revoked",
  "security.password_changed": "My password was changed",
  "security.email_changed": "My email address was changed",
  "security.phone_changed": "My phone number was changed",
  "security.signin_method_linked": "A new sign-in method was linked",
  "security.signin_method_removed": "A sign-in method was removed",
  "security.mfa_enabled": "Two-factor authentication was added",
  "security.mfa_disabled": "Two-factor authentication was removed",
};

export const NOTIFICATION_CATEGORY_GROUPS = {
  learning: {
    title: "Courses and classes",
    description: "Your courses, live classes and marked work in this academy.",
    categories: LEARNING_NOTIFICATION_CATEGORIES,
  },
  product: {
    title: "Certificates",
    description: "Certificates issued to you in this academy.",
    categories: PRODUCT_NOTIFICATION_CATEGORIES,
  },
  security: {
    title: "Security alerts & notifications",
    description:
      "Get notified when important changes are made to your account. We recommend keeping these on.",
    categories: SECURITY_NOTIFICATION_CATEGORIES,
  },
} as const;

/**
 * Categories sent in the app only. Announcements reach every member, and the
 * academy's email service is for transactional mail only, so they are never
 * emailed; their settings show no email switch.
 */
export const IN_APP_ONLY_NOTIFICATION_CATEGORIES: readonly NotificationPreferenceCategory[] = [
  "learning.announcement",
];

export type NotificationChannelPrefs = { email: boolean; inApp: boolean };
export type PartialNotificationChannelPrefs = {
  email?: boolean | undefined;
  inApp?: boolean | undefined;
};

/** Opt-out model: missing row means enabled. */
export function isNotificationCategoryEnabled(
  prefs: Record<string, boolean | undefined>,
  category: NotificationPreferenceCategory,
): boolean {
  return prefs[category] !== false;
}

export function buildDefaultNotificationPreferences(): Record<
  NotificationPreferenceCategory,
  NotificationChannelPrefs
> {
  const defaults = {} as Record<NotificationPreferenceCategory, NotificationChannelPrefs>;
  for (const key of NOTIFICATION_PREFERENCE_CATEGORIES) {
    defaults[key] = { email: true, inApp: true };
  }
  return defaults;
}

export function mergeNotificationPreferences(
  overrides: Record<string, PartialNotificationChannelPrefs | undefined>,
): Record<NotificationPreferenceCategory, NotificationChannelPrefs> {
  const merged = buildDefaultNotificationPreferences();
  for (const key of NOTIFICATION_PREFERENCE_CATEGORIES) {
    const override = overrides[key];
    if (override === undefined) continue;
    merged[key] = {
      email: override.email !== undefined ? override.email : merged[key].email,
      inApp: override.inApp !== undefined ? override.inApp : merged[key].inApp,
    };
  }
  return merged;
}
