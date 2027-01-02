import { PageGate } from "../../../components/patterns/PageGate";
import { AccountSettingsPageHeader } from "../../../features/account-settings/account-settings-page-header";
import { NotificationPreferencesForm } from "../../../features/learner/components/NotificationPreferencesForm";
import { WhatsappOptInForm } from "../../../features/learner/components/WhatsappOptInForm";
import { ServerApiError, serverApi } from "../../../lib/server-api";
import type { NotificationChannelPrefs } from "@atlas/contracts/membership/notification-preferences.catalog";
import type { WhatsappOptInDto } from "@atlas/contracts/whatsapp/whatsapp-notices.schemas";

type PreferencesResponse = {
  data: {
    notifications: Record<string, NotificationChannelPrefs>;
  };
};

export default async function ProfileNotificationsPage() {
  try {
    const [preferences, whatsapp] = await Promise.all([
      serverApi
        .get<PreferencesResponse>("/api/v1/me/preferences")
        .catch(() => ({ data: { notifications: {} } })),
      // Without it the WhatsApp section just stays hidden.
      serverApi
        .get<{ data: WhatsappOptInDto }>("/api/v1/me/whatsapp-notices")
        .then((response) => response.data)
        .catch(() => null),
    ]);

    return (
      <PageGate state="ready" title="Notifications">
        <AccountSettingsPageHeader
          title="Notification preferences"
          description="Control how and when you receive updates across different channels."
        />
        <NotificationPreferencesForm initial={preferences.data.notifications} />
        {whatsapp ? (
          <div className="mt-12">
            <WhatsappOptInForm initial={whatsapp} />
          </div>
        ) : null}
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return (
        <PageGate
          state="denied"
          title="Notifications"
          deniedMessage="You do not have permission to view notification preferences."
        />
      );
    }

    if (error instanceof ServerApiError) {
      return (
        <PageGate
          state="error"
          title="Notifications"
          errorMessage={`Failed to load notification preferences. Request ID: ${error.requestId}`}
        />
      );
    }

    throw error;
  }
}
