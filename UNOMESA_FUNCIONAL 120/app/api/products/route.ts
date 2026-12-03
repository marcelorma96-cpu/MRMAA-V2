import { readBoundedJson, takeDistributedRateLimit, RequestSafetyError } from "@/lib/server-scale";
import { requireVerifiedMfa } from "@/lib/mfa";
import { siteOrigin } from "@/lib/site-origin";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { permissionsFor } from "@/lib/permissions";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const service = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;


function requestSafety(req: NextRequest) {
  if (Number(req.headers.get("content-length") || 0) > 10_000)
    throw new Error("Solicitud inválida.");
  const origin = req.headers.get("origin");
  const ownOrigin = new URL(req.url).origin;
  if (origin && origin !== ownOrigin && origin !== siteOrigin(new URL(req.url).origin))
    throw new Error("Solicitud inválida.");
}

async function context(req: NextRequest, restaurantId: string) {
  if (!url || !anon || !service) throw new Error("No fue posible guardar el producto.");
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token || !restaurantId) throw new Error("Su sesión no es válida.");
  const publicClient = createClient(url, anon, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const admin = createClient(url, service, { auth: { autoRefreshToken: false, persistSession: false } });
  const authResult = await publicClient.auth.getUser(token);
  if (authResult.error || !authResult.data.user) throw new Error("Su sesión no es válida.");
  await requireVerifiedMfa(authResult.data.user, token);
  const membership = await publicClient.rpc("v2_effective_membership", { p_restaurant: restaurantId });
  if (membership.error || !permissionsFor(membership.data?.role, membership.data?.status).canManageQuoteProducts)
    throw new Error("Su acceso no permite administrar menús y productos.");
  const access = await publicClient.rpc("v2_application_access", { p_restaurant: restaurantId });
  // A delegated support member can operate on a paid restaurant without seeing its owner's billing.
  const writable = !access.error && (access.data == null
    ? (await publicClient.rpc("v2_billing_can_write", { p_restaurant: restaurantId })).data === true
    : access.data.id === restaurantId && access.data.can_write === true);
  if (!writable) throw new Error("Su prueba o suscripción terminó. Active un plan para realizar cambios.");
  return { admin, client: publicClient };
}

export async function POST(req: NextRequest) {
  try {
    requestSafety(req);
    const payload = await readBoundedJson(req, 10_000);
    const restaurantId = String(payload.restaurant_id || "").trim();
    const productId = String(payload.id || "").trim();
    const name = String(payload.name || "").trim().slice(0, 160);
    const description = String(payload.description || "").trim().slice(0, 10_000);
    const price = Number(payload.price);
    if (!name) throw new Error("Ingrese el nombre del menú o producto.");
    if (!Number.isFinite(price) || price < 0 || price > 999_999_999)
      throw new Error("Ingrese un precio válido.");
    const { admin, client } = await context(req, restaurantId);
    await takeDistributedRateLimit(admin, req, "products:write", 30);
    const result = productId
      ? await client.from("v2_quote_products").update({ name, description, price })
          .eq("id", productId).eq("restaurant_id", restaurantId).select("*").maybeSingle()
      : await client.from("v2_quote_products").insert({ restaurant_id: restaurantId, name, description, price })
          .select("*").single();
    if (result.error) {
      if (result.error.code === "23505")
        throw new Error("Ya existe un menú o producto con ese nombre. Use Editar para modificarlo.");
      throw new Error("No fue posible guardar el menú o producto. Intente nuevamente.");
    }
    if (!result.data) throw new Error("No se encontró el menú o producto que desea editar.");
    return NextResponse.json({ product: result.data });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No fue posible guardar el menú o producto." },
      { status: error instanceof RequestSafetyError ? error.status : 400 },
    );
  }
}
