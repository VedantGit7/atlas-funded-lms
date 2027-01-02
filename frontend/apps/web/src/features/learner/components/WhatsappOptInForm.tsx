"use client";

import { useId, useState } from "react";
import type { WhatsappOptInDto } from "@atlas/contracts/whatsapp/whatsapp-notices.schemas";
import { ClientApiError, clientApi } from "../../../lib/client-api";
import { AccountSettingsToast } from "../../account-settings/account-settings-toast";
import { useAccountTheme } from "../../account-settings/account-theme-context";

/** Shows a stored number (919876543210) as +919876543210. */
function displayPhone(phone: string | null): string {
  return phone ? `+${phone}` : "";
}

/**
 * The learner's agreement to get notices on WhatsApp (competitor plan #16,
 * #18): a number with its country code and a tick box with the exact words
 * they agree to. Hidden until the academy sends some notice by WhatsApp,
 * unless the learner already agreed, so they can always stop it.
 */
export function WhatsappOptInForm({ initial }: { initial: WhatsappOptInDto }) {
  const { classes } = useAccountTheme();
  const [state, setState] = useState(initial);
  const [phone, setPhone] = useState(displayPhone(initial.phone));
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const phoneId = useId();
  const helpId = useId();
  const agreeId = useId();

  if (!state.available && !state.optedIn) return null;

  async function submit(optedIn: boolean) {
    setBusy(true);
    setError(null);
    try {
      const response = await clientApi.put<{ data: WhatsappOptInDto }>(
        "/api/v1/me/whatsapp-notices",
        optedIn ? { optedIn: true, phone, agreed: true } : { optedIn: false },
        "whatsapp-opt-in-update",
      );
      setState(response.data);
      setPhone(displayPhone(response.data.phone));
      setAgreed(false);
      setToast(optedIn ? "WhatsApp messages turned on" : "WhatsApp messages stopped");
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className={classes.sectionTitle}>WhatsApp</h2>
        <p className={classes.sectionDesc}>
          Get seat decisions, reward codes and other notices about your learning on WhatsApp too.
          Your email and in-app settings above still decide which kinds you get.
        </p>
      </div>

      <div className={`${classes.panel} space-y-4 p-4`}>
        {state.optedIn ? (
          <>
            <p className="text-sm text-[var(--acct-on-surface)]">
              On, to <span className="font-semibold">{displayPhone(state.phone)}</span>
              {state.optedInAt
                ? ` since ${new Date(state.optedInAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`
                : ""}
              .
            </p>
            <button
              type="button"
              className={classes.outlineButton}
              disabled={busy}
              onClick={() => {
                void submit(false);
              }}
            >
              {busy ? "Saving…" : "Stop WhatsApp messages"}
            </button>
          </>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit(true);
            }}
          >
            <div className="space-y-2">
              <label htmlFor={phoneId} className={classes.label}>
                WhatsApp number
              </label>
              <input
                id={phoneId}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                maxLength={24}
                disabled={busy}
                aria-describedby={helpId}
                onChange={(event) => {
                  setPhone(event.target.value);
                }}
                className={`${classes.field} max-w-xs`}
              />
              <p id={helpId} className={classes.helper}>
                With the country code, for example +91 98765 43210.
              </p>
            </div>
            <div className="flex items-start gap-3">
              <input
                id={agreeId}
                type="checkbox"
                checked={agreed}
                disabled={busy}
                onChange={(event) => {
                  setAgreed(event.target.checked);
                }}
                className="mt-1 h-4 w-4 shrink-0"
              />
              <label htmlFor={agreeId} className="text-sm text-[var(--acct-on-surface)]">
                {state.consentText}
              </label>
            </div>
            <button
              type="submit"
              className={classes.primaryButton}
              disabled={busy || !agreed || phone.trim().length === 0}
            >
              {busy ? "Saving…" : "Turn on WhatsApp messages"}
            </button>
          </form>
        )}

        {error ? (
          <p role="alert" className={classes.errorBanner}>
            {error}
          </p>
        ) : null}
      </div>

      <AccountSettingsToast
        message={toast ?? ""}
        open={toast !== null}
        onClose={() => {
          setToast(null);
        }}
      />
    </section>
  );
}
