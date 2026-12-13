"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import {
  captureUtmFromSearchParams,
  persistUtmAttribution,
  sendSignupAttributionEvent,
} from "@/lib/attribution/utm-storage";
const loadPublicSignupRequestSchema = () =>
  import("@atlas/contracts/domain-identity/schemas/public-auth").then(
    (module) => module.PublicSignupRequestSchema,
  );
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { identityBlockMessageFromQuery } from "@/lib/auth-messages";
import { useLazyZodForm } from "@/lib/forms/use-lazy-zod-form";
import { HiddenFormField } from "@/lib/forms/hidden-form-field";
import { valuesToFormData } from "@/lib/forms/values-to-form-data";
import { signupAction, type SignupActionState } from "../_actions/signup-action";
import { TermsAgreement } from "../../_components/TermsAgreement";

const TERMS_REQUIRED_MESSAGE = "Tick the box to agree to the Terms and Privacy Policy.";

const fieldLabelClass = "mb-2 block text-[13px] font-semibold text-[var(--fba-tx2)]";

const fieldInputClass =
  "w-full rounded-[10px] border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] px-4 py-3 text-[15px] text-[var(--fba-tx)] outline-none transition-colors placeholder:text-[var(--fba-tx3)] focus:border-[var(--fba-ind)] aria-[invalid=true]:border-[var(--fba-red)]";

const primaryButtonClass =
  "w-full rounded-[10px] bg-[var(--fba-ind)] px-4 py-4 text-[15px] font-bold text-white shadow-[0_10px_40px_rgba(0,0,0,0.07)] transition-colors hover:bg-[var(--fba-ind-d)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60";

const inlineLinkClass =
  "text-[13px] font-semibold text-[var(--fba-ind-tx)] transition-colors hover:underline";

const SOCIAL_PROVIDERS = [
  {
    id: "google",
    label: "Google",
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden focusable="false">
        <path
          fill="#4285F4"
          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"
        />
        <path
          fill="#34A853"
          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.26 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"
        />
        <path
          fill="#FBBC05"
          d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84z"
        />
        <path
          fill="#EA4335"
          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z"
        />
      </svg>
    ),
  },
  // Apple sign-in is deferred (launch plan, "Later: Apple sign-in").
] as const;

const initialState: SignupActionState = {
  ok: false,
  message: "",
  requestId: "",
};

export type SignupPageQuery = Record<string, string | undefined>;

/**
 * The sign-up form. The page passes the address's query in, so the form is
 * in the first HTML rather than behind a loading placeholder (QA review 1 m43).
 */
export function SignupForm({ query }: { query: SignupPageQuery }) {
  const searchParams = new URLSearchParams(
    Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  const searchKey = searchParams.toString();
  const inviteToken = searchParams.get("inviteToken") ?? searchParams.get("token") ?? "";
  const referralCodeFromUrl = (searchParams.get("ref") ?? searchParams.get("referralCode") ?? "")
    .trim()
    .toUpperCase();
  const redirectTo = searchParams.get("next") ?? undefined;
  const identityBlocked = identityBlockMessageFromQuery(searchParams.get("error"));
  const oauthFailed = searchParams.get("error") === "oauth" || identityBlocked !== null;
  const [state, formAction, pending] = useActionState(signupAction, initialState);

  const [referralsEnabled, setReferralsEnabled] = useState(Boolean(referralCodeFromUrl));

  useEffect(() => {
    const cancelled = { current: false };
    void (async () => {
      try {
        const response = await fetch("/api/v1/public/referral/status", {
          method: "GET",
          credentials: "include",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) return;
        const json = (await response.json()) as { data?: { enabled?: boolean } };
        if (!cancelled.current) {
          setReferralsEnabled(Boolean(json.data?.enabled) || Boolean(referralCodeFromUrl));
        }
      } catch {
        // Keep field visible if URL already has a referral code.
      }
    })();
    return () => {
      cancelled.current = true;
    };
  }, [referralCodeFromUrl]);

  // After a sign-up the emailed link finishes it, where the password is chosen
  // (security review 5.3, finding 1). Route to the verify-email screen (full
  // navigation, matching the sign-in flow) for "check your inbox" guidance and
  // a resend control.
  useEffect(() => {
    const attribution = captureUtmFromSearchParams(new URLSearchParams(searchKey));
    if (attribution) {
      persistUtmAttribution(attribution);
    }
  }, [searchKey]);

  useEffect(() => {
    if (state.verificationRequired) {
      void sendSignupAttributionEvent();
      const params = new URLSearchParams({ status: "sent" });
      if (state.email) {
        params.set("email", state.email);
      }
      window.location.href = `/verify-email?${params.toString()}`;
    }
  }, [state.verificationRequired, state.email]);

  // Only a sign-up whose "I agree" box is ticked may open an account with
  // Google (launch plan 5.7); signup=1 asks for that.
  const buildSocialHref = (provider: string) => {
    const params = new URLSearchParams();
    // A new account stays signed in, as one opened by email does.
    params.set("remember", "1");
    params.set("signup", "1");
    if (redirectTo) {
      params.set("next", redirectTo);
    }
    return `/auth/oauth/${provider}?${params.toString()}`;
  };

  const form = useLazyZodForm({
    schema: loadPublicSignupRequestSchema,
    errorField: "email",
    defaultValues: {
      displayName: "",
      email: "",
      inviteToken: inviteToken || undefined,
      referralCode: referralCodeFromUrl || undefined,
    },
  });
  // Typed as the validated value (true), but unset until the box is ticked.
  const agreed = Boolean(form.watch("acceptTerms") as boolean | undefined);

  return (
    <Form {...form}>
      <div className="mb-8">
        <h2
          id="signup-title"
          className="mb-2 text-[32px] font-extrabold leading-[1.2] tracking-[-0.01em] text-[var(--fba-tx)]"
        >
          Create your account
        </h2>
        <p className="text-[15px] leading-[1.6] text-[var(--fba-tx2)]">
          Already have an account?{" "}
          <Link href="/login" className={inlineLinkClass}>
            Sign In
          </Link>
        </p>
      </div>

      <form
        aria-labelledby="signup-title"
        className="space-y-4"
        method="post"
        // Our own messages under each field, not the browser's (QA review 1 m36).
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit((values) => {
            const formValues: Record<string, string | undefined> = {
              displayName: values.displayName,
              email: values.email,
              // Validation only admits a ticked box.
              acceptTerms: "true",
              ...(typeof values.inviteToken === "string"
                ? { inviteToken: values.inviteToken }
                : {}),
              ...(typeof values.referralCode === "string"
                ? { referralCode: values.referralCode }
                : {}),
              // The page to open once the emailed link finishes the sign-up.
              ...(redirectTo ? { next: redirectTo } : {}),
            };
            formAction(valuesToFormData(formValues));
          })(event);
        }}
      >
        {inviteToken ? <HiddenFormField control={form.control} name="inviteToken" /> : null}

        <FormField
          control={form.control}
          name="displayName"
          render={({ field }) => (
            <FormItem className="space-y-0">
              <FormLabel className={fieldLabelClass}>Full name</FormLabel>
              <FormControl>
                <input
                  {...field}
                  required
                  aria-required="true"
                  type="text"
                  autoComplete="name"
                  placeholder="Your full name"
                  className={fieldInputClass}
                />
              </FormControl>
              <FormMessage className="mt-2 text-[13px] text-[var(--fba-red-tx)]" />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem className="space-y-0">
              <FormLabel className={fieldLabelClass}>Email</FormLabel>
              <FormControl>
                <input
                  {...field}
                  required
                  aria-required="true"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  className={fieldInputClass}
                />
              </FormControl>
              <FormMessage className="mt-2 text-[13px] text-[var(--fba-red-tx)]" />
            </FormItem>
          )}
        />

        {referralsEnabled ? (
          <FormField
            control={form.control}
            name="referralCode"
            render={({ field }) => (
              <FormItem className="space-y-0">
                <FormLabel className={fieldLabelClass}>Referral code (optional)</FormLabel>
                <FormControl>
                  <input
                    {...field}
                    value={typeof field.value === "string" ? field.value : ""}
                    type="text"
                    autoComplete="off"
                    placeholder="Friend's referral code"
                    className={fieldInputClass}
                    onChange={(event) => {
                      field.onChange(event.target.value.toUpperCase());
                    }}
                  />
                </FormControl>
                <FormMessage className="mt-2 text-[13px] text-[var(--fba-red-tx)]" />
              </FormItem>
            )}
          />
        ) : null}

        <FormField
          control={form.control}
          name="acceptTerms"
          render={({ field, fieldState }) => (
            <TermsAgreement
              checked={Boolean(field.value as boolean | undefined)}
              onCheckedChange={(checked) => {
                field.onChange(checked ? true : undefined);
                if (checked) form.clearErrors("acceptTerms");
              }}
              error={fieldState.error ? TERMS_REQUIRED_MESSAGE : null}
            />
          )}
        />

        {state.message || oauthFailed ? (
          <p
            role="alert"
            className={
              state.ok
                ? "text-[13px] text-[var(--fba-grn)]"
                : "text-[13px] text-[var(--fba-red-tx)]"
            }
          >
            {state.message ||
              (identityBlocked ?? "We couldn't sign you up with Google. Please try again.")}
          </p>
        ) : null}

        <p className="text-[13px] leading-[1.6] text-[var(--fba-tx2)]">
          We&apos;ll email you a link to choose your password and finish creating your account.
        </p>

        <button
          type="submit"
          disabled={pending || form.formState.isSubmitting}
          className={primaryButtonClass}
        >
          {pending || form.formState.isSubmitting ? "Sending link..." : "Continue"}
        </button>
      </form>

      <div className="my-6 flex items-center gap-3" aria-hidden>
        <span className="h-px flex-1 bg-[var(--fba-bdr)]" />
        <span className="text-[12px] font-medium text-[var(--fba-tx3)]">Or</span>
        <span className="h-px flex-1 bg-[var(--fba-bdr)]" />
      </div>

      <div className="grid grid-cols-1 gap-3">
        {SOCIAL_PROVIDERS.map((provider) => (
          <a
            key={provider.id}
            href={buildSocialHref(provider.id)}
            aria-disabled={!agreed}
            onClick={(event) => {
              if (agreed) return;
              // No account is opened without agreement, with Google too.
              event.preventDefault();
              form.setError("acceptTerms", { type: "required", message: TERMS_REQUIRED_MESSAGE });
            }}
            className="flex items-center justify-center gap-2.5 rounded-[10px] border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] px-4 py-3 text-[14px] font-semibold text-[var(--fba-tx)] transition-colors hover:border-[var(--fba-tx3)] hover:bg-[var(--fba-bg2)] aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
          >
            {provider.icon}
            Sign up with {provider.label}
          </a>
        ))}
      </div>
    </Form>
  );
}
