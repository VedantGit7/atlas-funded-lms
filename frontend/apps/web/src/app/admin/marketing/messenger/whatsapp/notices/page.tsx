import { AdminPageGate } from "../../../../../../components/patterns/AdminPageGate";
import { WhatsappNoticesPanel } from "../../../../../../features/admin/grow/WhatsappNoticesPanel";
import { runTenantStateGate } from "../../../../../../lib/server/tenant-state-gate";

/** Which learner notices go by WhatsApp (competitor plan #16, #18). */
export default async function AdminWhatsappNoticesPage() {
  const gate = await runTenantStateGate();
  if (gate.kind !== "ok") {
    return (
      <AdminPageGate
        screenId="T83"
        state="denied"
        title="WhatsApp notices"
        deniedMessage="This academy is not available."
      />
    );
  }

  return (
    <AdminPageGate screenId="T83" state="ready" title="WhatsApp notices">
      <WhatsappNoticesPanel />
    </AdminPageGate>
  );
}
