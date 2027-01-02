import type { TenantTx } from "@atlas/db";

/** The academy's next invoice number, such as INV-00042; shared by every product sold. */
export async function allocateInvoiceNumber(tx: TenantTx, paymentOrderId: string): Promise<string> {
  const invoiceRows = await tx.$queryRawUnsafe<
    Array<{ prefix: string | null; next_number: number | null }>
  >(
    `
    update learner_billing_config
    set
      invoice_next_number = coalesce(invoice_next_number, 1) + 1,
      updated_at = now()
    where tenant_id = app.current_tenant_id()
    returning
      invoice_prefix as prefix,
      (invoice_next_number - 1) as next_number
    `,
  );
  const invoiceRow = invoiceRows[0];
  const invoicePrefix =
    (invoiceRow?.prefix?.trim() || "INV").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16) || "INV";
  return invoiceRow?.next_number != null
    ? `${invoicePrefix}-${String(invoiceRow.next_number).padStart(5, "0")}`
    : `INV-${paymentOrderId.slice(0, 8).toUpperCase()}`;
}
