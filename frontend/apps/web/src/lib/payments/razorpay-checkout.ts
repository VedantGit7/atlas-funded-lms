/**
 * Razorpay's hosted checkout, opened in the page. Shared by course checkout
 * and paid trading competitions: the server makes the Razorpay order and the
 * paid webhook does the fulfilment, so the browser only shows the payment
 * window and moves on to the success page.
 */

export type RazorpayClientCheckout = {
  provider: "razorpay";
  keyId: string;
  orderId: string;
  amountCents: number;
  currency: string;
  name: string;
  description?: string | undefined;
};

type RazorpayCheckoutInstance = {
  open: () => void;
  on: (event: string, handler: (response: unknown) => void) => void;
};

type RazorpayCheckoutConstructor = new (
  options: Record<string, unknown>,
) => RazorpayCheckoutInstance;

export function loadRazorpayCheckoutScript(): Promise<RazorpayCheckoutConstructor> {
  return new Promise((resolve, reject) => {
    const existing = (window as unknown as { Razorpay?: RazorpayCheckoutConstructor }).Razorpay;
    if (existing) {
      resolve(existing);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => {
      const ctor = (window as unknown as { Razorpay?: RazorpayCheckoutConstructor }).Razorpay;
      if (!ctor) {
        reject(new Error("Razorpay Checkout failed to load."));
        return;
      }
      resolve(ctor);
    };
    script.onerror = () => {
      reject(new Error("Unable to load Razorpay Checkout."));
    };
    document.body.appendChild(script);
  });
}

/** Opens the payment window; resolves once paid (after moving to `successUrl`), rejects when closed or failed. */
export async function openRazorpayCheckout(
  checkout: RazorpayClientCheckout,
  successUrl: string,
): Promise<void> {
  const RazorpayCtor = await loadRazorpayCheckoutScript();
  await new Promise<void>((resolve, reject) => {
    const rzp = new RazorpayCtor({
      key: checkout.keyId,
      amount: checkout.amountCents,
      currency: checkout.currency,
      name: checkout.name,
      description: checkout.description ?? checkout.name,
      order_id: checkout.orderId,
      handler: () => {
        // Fulfilment is done by the Razorpay webhook; move on to the success page.
        window.location.assign(successUrl);
        resolve();
      },
      modal: {
        ondismiss: () => {
          reject(new Error("Payment cancelled."));
        },
      },
    });
    rzp.on("payment.failed", () => {
      reject(new Error("Payment failed. Please try again."));
    });
    rzp.open();
  });
}
