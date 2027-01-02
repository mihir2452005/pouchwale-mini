import { API_SCOPES } from "@/server/permissions";
import { hasDatabase } from "@/server/db";
import { resolveCaller } from "@/server/http";

/**
 * GET /api/v1/openapi.json — machine-readable description of the v1 API (OpenAPI 3.1).
 * Open it in any OpenAPI viewer (Swagger UI, Postman, Insomnia) to try the endpoints.
 * v1 never changes in a breaking way: new fields may be added; breaking changes go to /api/v2.
 */
const list = (name: string) => ({
  type: "object",
  properties: { data: { type: "array", items: { $ref: `#/components/schemas/${name}` } }, meta: { $ref: "#/components/schemas/Meta" } },
});
const filters = ["q", "status", "from", "to", "limit", "offset"].map(name => ({
  name, in: "query", required: false,
  schema: name === "limit" || name === "offset" ? { type: "integer" } : { type: "string" },
  description: { q: "Search text", status: "Filter by status", from: "From date, YYYY-MM-DD (India time)", to: "To date, YYYY-MM-DD", limit: "1–100, default 25", offset: "Rows to skip" }[name],
}));
const secured = (scope: string, summary: string, schema: object, parameters: object[] = []) => ({
  get: { summary, security: [{ apiKey: [scope] }], parameters, responses: { 200: { description: "OK", content: { "application/json": { schema } } }, 401: { $ref: "#/components/responses/Error" }, 403: { $ref: "#/components/responses/Error" } } },
});

const spec = {
  openapi: "3.1.0",
  info: {
    title: "Pouchwale Mini API",
    version: "1.0.0",
    description: "Read-only access to Pouchwale Mini data for other apps and pages. Create a key in Admin → API keys and send it as `Authorization: Bearer pwk_…`. Money is in paise (₹1 = 100). Errors always look like `{ \"error\": { \"code\", \"message\" } }`.",
  },
  servers: [{ url: "/api/v1" }],
  components: {
    securitySchemes: { apiKey: { type: "http", scheme: "bearer", description: "Scopes: " + Object.entries(API_SCOPES).map(([k, v]) => `${k} (${v})`).join(", ") } },
    responses: { Error: { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } } },
    schemas: {
      Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" } } } } },
      Meta: { type: "object", properties: { total: { type: "integer" }, limit: { type: "integer" }, offset: { type: "integer" } } },
      OrderItem: { type: "object", properties: { product: { type: "string" }, finish: { type: "string" }, size: { type: "string" }, qty: { type: "integer" }, description: { type: "string" }, perPiece: { type: "integer" }, total: { type: "integer" } } },
      Order: { type: "object", properties: {
        id: { type: "string" }, code: { type: "string", example: "ORD-0123" }, status: { type: "string", enum: ["placed", "artwork_pending", "artwork_approved", "in_production", "quality_check", "dispatched", "delivered", "cancelled"] },
        paymentStatus: { type: "string" }, items: { type: "array", items: { $ref: "#/components/schemas/OrderItem" } }, pieces: { type: "integer" },
        subtotal: { type: "integer" }, gst: { type: "integer" }, shipping: { type: "integer" }, total: { type: "integer" },
        contactName: { type: "string" }, mobile: { type: "string" }, address: { type: "string" }, city: { type: "string" }, pincode: { type: "string" }, gstin: { type: ["string", "null"] },
        courier: { type: ["string", "null"] }, awb: { type: ["string", "null"] }, placedAt: { type: "string", format: "date-time" },
      } },
      Customer: { type: "object", properties: {
        id: { type: "string" }, name: { type: ["string", "null"] }, mobile: { type: "string" }, email: { type: ["string", "null"] }, source: { type: "string" },
        orders: { type: "integer" }, spentPaise: { type: "integer" }, lastOrderAt: { type: ["string", "null"] }, enquiries: { type: "integer" }, createdAt: { type: "string" },
      } },
      Lead: { type: "object", properties: {
        id: { type: "string" }, ref: { type: "string" }, name: { type: "string" }, phone: { type: "string" }, topic: { type: ["string", "null"] },
        kind: { type: "string", enum: ["sampleKit", "callback"], description: "callback: only on requests from before 2027" }, email: { type: ["string", "null"] }, address: { type: ["string", "null"] },
        pincode: { type: ["string", "null"] }, product: { type: ["string", "null"] }, phoneVerified: { type: "boolean" },
        amount: { type: ["integer", "null"] }, paymentStatus: { type: ["string", "null"] }, paidAt: { type: ["string", "null"] },
        message: { type: ["string", "null"] }, status: { type: "string", enum: ["new", "sent", "cancelled"] },
        courier: { type: ["string", "null"] }, awb: { type: ["string", "null"] }, sentAt: { type: ["string", "null"] }, createdAt: { type: "string" },
      } },
    },
  },
  paths: {
    "/health": { get: { summary: "Is the service and its database up?", responses: { 200: { description: "Up" }, 503: { description: "Database down" } } } },
    "/catalog": { get: { summary: "Products, sizes, finishes, company details and the price list (public)", responses: { 200: { description: "OK" } } } },
    "/content": { get: { summary: "All website text as edited in the admin (public). Add ?section=hero for one section", parameters: [{ name: "section", in: "query", schema: { type: "string" } }], responses: { 200: { description: "OK" }, 404: { description: "No such section" } } } },
    "/media/{id}": { get: { summary: "An uploaded image, such as the logo (public)", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "The image" }, 404: { description: "Not found" } } } },
    "/orders": secured("orders:read", "List orders", list("Order"), filters),
    "/orders/{code}": secured("orders:read", "One order with its status history", { type: "object", properties: { data: { $ref: "#/components/schemas/Order" } } }, [{ name: "code", in: "path", required: true, schema: { type: "string" } }]),
    "/customers": secured("customers:read", "List customers with order totals", list("Customer"), [...filters, { name: "sort", in: "query", schema: { type: "string", enum: ["recent", "spent", "orders"] } }]),
    "/customers/{id}": secured("customers:read", "One customer with orders and enquiries", { type: "object" }, [{ name: "id", in: "path", required: true, schema: { type: "string" } }]),
    "/leads": secured("leads:read", "List sample kit requests", list("Lead"), filters),
    "/analytics/summary": secured("analytics:read", "Dashboard figures", { type: "object" }, [{ name: "days", in: "query", schema: { type: "integer", enum: [7, 30, 90, 365] } }]),
  },
};

/**
 * Only for a logged-in admin or a valid API key: to anyone else the address doesn't exist, so the API's map isn't
 * handed to strangers. (The live website has no API keys, so there it is never shown.)
 */
export async function GET(req: Request) {
  const hidden = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (!hasDatabase()) return hidden();
  const caller = await resolveCaller(req).catch(() => null);
  if (!caller || caller.kind === "public") return hidden();
  return Response.json(spec, { headers: { "cache-control": "private, no-store" } });
}
