# GSTIN verification

## What the site checks now (offline, free)

`src/lib/gstin.ts` runs in the browser and again on the server:

1. **Shape:** 15 characters: 2-digit state code, 10-character PAN, entity number, `Z`, check character.
2. **State code:** 01–38, or 97 / 99.
3. **Check character:** the 15th character is recomputed with the GST network's mod-36 checksum.

This catches typos (about 35 in 36 single-character mistakes), but it cannot tell whether the number is
actually registered, active or cancelled, or whose it is.

## Live verification (needs a provider, server-side only)

The GST network does not offer a free public API. You use a GST Suvidha Provider (GSP) or a KYC API,
for example Masters India, ClearTax, Cashfree Verification Suite or Signzy:

1. Sign up and get API keys. Keep them in Render environment variables, never in the frontend.
2. In the checkout server action, after `isValidGstin` passes, call the provider's "search taxpayer" endpoint.
3. It returns the legal and trade name, status (Active / Cancelled / Suspended), registration date and address.
4. Accept only **Active** numbers, and show the legal name back to the customer to confirm
   ("Invoice to: ABC FOODS PVT LTD — is that right?").
5. Cache results for a day to save per-call fees (typically ₹0.5–₹3 a lookup).

Free manual check: https://services.gst.gov.in/services/searchtp (search by GSTIN, needs a captcha).
