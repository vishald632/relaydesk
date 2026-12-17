export const razorpayIds = {
  plan: /^plan_[A-Za-z0-9]+$/,
  subscription: /^sub_[A-Za-z0-9]+$/,
  payment: /^pay_[A-Za-z0-9]+$/,
  refund: /^rfnd_[A-Za-z0-9]+$/,
  account: /^acc_[A-Za-z0-9]+$/,
  event: /^[A-Za-z0-9_:-]{1,128}$/,
};

export const billingTestOrigin = /^(?:https:\/\/review-relaydesk-preview-[a-f0-9]{8}\.[a-z0-9-]+\.workers\.dev|https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?|https:\/\/[a-z0-9.-]+\.test)$/;

export function razorpayCheckoutUrl(value) {
  try {
    const url = new URL(value);
    return url.origin === "https://rzp.io" && !url.username && !url.password && url.pathname.length > 1 ? url.href : null;
  } catch { return null; }
}

export async function verifyRazorpaySignature(secret, signature, body) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), {name:"HMAC",hash:"SHA-256"}, false, ["verify"]);
  const bytes = Uint8Array.from(signature.match(/../g), hex => Number.parseInt(hex,16));
  return crypto.subtle.verify("HMAC", key, bytes, body);
}

export async function requestRazorpay(env, fetcher, path, body) {
  const response = await fetcher("https://api.razorpay.com/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {authorization:"Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET), "content-type":"application/json"},
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    const error = new Error("Razorpay rejected the request.");
    error.providerStatus = response.status;
    throw error;
  }
  return response.json();
}
