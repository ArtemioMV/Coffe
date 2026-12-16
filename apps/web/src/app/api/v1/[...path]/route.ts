import { randomBytes } from "node:crypto";
import { z } from "zod";
import QRCode from "qrcode";
import { db, Prisma } from "@restaurant/database";
import { claimDeadline, claimInput, holidayList, feedbackInput, parsePatch, tableInput, transitionInput } from "@restaurant/contracts";
import { assert, body, checkOrigin, failure, HttpError, json } from "@/lib/http";
import { origin } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { currentUser, digest, login, logout, register, requireUser, requestReset, resetPassword, updateProfile } from "@/modules/identidad/service";
import { menu, invalidateMenu } from "@/modules/catalogo/service";
import { isProductUpload, productPhoto, productRequest, saveProduct } from "@/modules/catalogo/product-editor";
import { accessibleOrder, changeOrder, createOrder, listPanelOrders } from "@/modules/pedidos/service";
import { viewFor } from "@/modules/pedidos/order-model";
import { serial } from "@/lib/transaction";
import { closeTable, openTable, tableList } from "@/modules/mesas/service";
import { notifications, staffIds, event } from "@/modules/notificaciones/service";
import { paymentBalance, payOrder, ticketData } from "@/modules/caja/service";
import { googleReviewsEnabled, loadGoogleReviews } from "@/modules/inicio/google-reviews";
import { socialInput, socialSettings, updateSocial } from "@/modules/social/service";
import { changeItem } from "@/modules/pedidos/items";
import { accountView, requestBill, reopenAccount } from "@/modules/cuentas/service";
import { currentShift, openShift, closeShift, shiftHistory } from "@/modules/caja/shifts";
import { createGuestSession, guestAccount, guestAction, guestSession, guestVisitCode, verifyGuestVisit } from "@/modules/cuentas/guest";
import { editPendingOrder } from "@/modules/pedidos/edit";
import { moveAttention } from "@/modules/mesas/transfers";
import { activeZones, tableZone } from "@/modules/mesas/zones";
import { loginPin } from "@/modules/identidad/staff";
import { configuredBusiness, publicContact, settings } from "@/modules/configuracion/service";
import { setRequestArea, withRequest } from "@/lib/request-context";
import { apiArea, roleRestrictions, saveRoleRestrictions, withAreas } from "@/modules/identidad/permissions";
import { homeAdminData, saveHomeContent } from "@/modules/inicio/home-content";
import { readiness } from "@/lib/readiness";
import { moveStock } from "@/modules/inventario/operations";
import { architectureApi } from "@/modules/operacion/architecture-api";
import { operation } from "@/modules/operacion/idempotency";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path: string[] }> };
const token = (r: Request) => r.headers.get("authorization")?.replace(/^Bearer /, "") || null;

async function route(request: Request, context: Context) {
  try {
    const parts = (await context.params).path;
    let path = parts.join("/");
    const method = request.method;
    if (!["GET", "HEAD"].includes(method)) checkOrigin(request);
    setRequestArea(apiArea("api", parts));
    const adapted = await architectureApi(request, parts);
    if (adapted) return adapted;
    const aliases: Record<string, string> = { "public/carta": "menu", "public/pedidos": "orders", "public/cuenta": "public/account", "public/cuenta/solicitar": "public/account/request", "public/llamar-mozo": "public/call-waiter", "mozo/mesas": "tables", "mozo/pedidos": "orders", "mozo/pedidos/pendientes": "orders" };
    path = aliases[path] ?? path;
    if (parts[0] === "public" && parts[1] === "mesa" && parts[2] && method === "GET") {
      await rateLimit(request, "table-session", 30);
      const session = await createGuestSession(parts[2], randomBytes(24).toString("hex"));
      return json({ sessionToken: session.token, expiresAt: session.expiresAt, account: await guestAccount(session.token) });
    }

    if (path === "health" && method === "GET") return json({ status: "ok", service: "restaurant-api", version: "v1" });
    if (path === "ready" && method === "GET") { const state = await readiness(); return json(state, state.ready ? 200 : 503); }
    if (path === "menu" && method === "GET") return json({ categories: await menu() });
    if (parts[0] === "public" && parts[1] === "table-session" && parts[2] && method === "POST") {
      await rateLimit(request, "table-session", 30);
      return json(await createGuestSession(z.string().min(16).max(150).parse(parts[2]), request.headers.get("idempotency-key"), token(request)), 201);
    }
    if (path === "public/account" && method === "GET") return json(await guestAccount(token(request) || ""));
    if (path === "public/account/verify" && method === "POST") {
      await rateLimit(request, "guest-visit", 15);
      const access = token(request) || "";
      const session = await guestSession(db, access);
      await rateLimit(request, `guest-visit:${session.attentionId}`, 6, "shared");
      await verifyGuestVisit(access, await body(request));
      return json(await guestAccount(access));
    }
    if (["public/account/request", "public/call-waiter"].includes(path) && method === "POST") {
      const access = token(request) || "";
      await rateLimit(request, `table-call:${digest(access).slice(0, 16)}`, 5);
      const action = path === "public/call-waiter" ? "call" : "bill";
      if (action === "call") {
        await rateLimit(request, "call-waiter", 30);
        const session = await guestSession(db, access);
        await rateLimit(request, `call-waiter:${session.attentionId}`, 5, "shared");
      }
      return json(await guestAction(access, action, request.headers.get("idempotency-key")));
    }
    if (path === "cash/shifts" && method === "GET") return json({ shift: await currentShift(await requireUser(["ADMIN", "SUPERVISOR", "CASHIER"])) });
    if (path === "cash/shifts/history" && method === "GET") {
      const actor = await requireUser(["ADMIN", "SUPERVISOR", "CASHIER"]);
      const page = z.coerce.number().int().min(1).max(10000).parse(new URL(request.url).searchParams.get("page") ?? "1");
      return json(await shiftHistory(actor, page));
    }
    if (path === "cash/shifts" && method === "POST") return json(await openShift(await body(request), request.headers.get("idempotency-key"), await requireUser(["ADMIN", "SUPERVISOR", "CASHIER"])), 201);
    if (parts[0] === "cash" && parts[1] === "shifts" && parts[3] === "close" && method === "POST") return json(await closeShift(z.cuid().parse(parts[2]), await body(request), await requireUser(["ADMIN", "SUPERVISOR", "CASHIER"])));
    if (parts[0] === "accounts" && parts[1]) {
      const actor = await requireUser(["ADMIN", "WAITER", "CASHIER"]);
      const id = z.cuid().parse(parts[1]);
      if (parts.length === 2 && method === "GET") return json(await accountView(id, actor));
      if (parts.length === 3 && parts[2] === "guest-code" && method === "GET") return json(await guestVisitCode(id, actor));
      if (["request-bill", "reopen"].includes(parts[2]) && method === "POST") {
        const data = z.object({ version: z.number().int().min(0) }).parse(await body(request));
        return json(await (parts[2] === "reopen" ? reopenAccount : requestBill)(id, data.version, actor));
      }
      if (parts[2] === "move" && method === "POST") return json(await moveAttention(id, await body(request), actor));
    }
    if (parts[0] === "items" && parts[2] === "transition" && method === "POST") {
      const actor = await requireUser(["ADMIN", "WAITER", "KITCHEN"]);
      const data = transitionInput.parse(await body(request));
      return json({ order: await changeItem(z.cuid().parse(parts[1]), data.action, data.version, data.reason, actor) });
    }
    if (path === "business" && method === "GET") {
      const [data, contact] = await Promise.all([configuredBusiness(), publicContact()]);
      return json({ ...data, ...contact, appName: process.env.NEXT_PUBLIC_APP_NAME || "La Posada Cajamarquina" });
    }
    if (path === "public/reviews" && method === "GET") {
      if (!googleReviewsEnabled()) return json({ reviews: null });
      await rateLimit(request, "public-reviews", 20);
      return json({ reviews: await loadGoogleReviews() });
    }
    if (path === "admin/social" && method === "GET") {
      await requireUser(["ADMIN"]);
      return json({ settings: await socialSettings() });
    }
    if (path === "admin/social" && method === "PUT") {
      const actor = await requireUser(["ADMIN"]);
      const parsed = socialInput.safeParse(await body(request));
      if (!parsed.success) return json({ error: parsed.error.issues[0].message }, 422);
      return json({ settings: await updateSocial(parsed.data, actor.id) });
    }
    if (path === "admin/permissions" && method === "GET") { await requireUser(["ADMIN"]); return json(await roleRestrictions()); }
    if (path === "admin/permissions" && method === "PUT") return json(await saveRoleRestrictions(await body(request), await requireUser(["ADMIN"])));
    if (path === "admin/home" && method === "GET") { await requireUser(["ADMIN"]); return json(await homeAdminData()); }
    if (path === "admin/home" && method === "PUT") return json(await saveHomeContent(await body(request), await requireUser(["ADMIN"])));

    if (path === "auth/me" && method === "GET") return json({ user: await withAreas(await currentUser()) });
    if (path === "auth/me" && method === "PATCH") {
      await rateLimit(request, "profile", 10);
      const actor = await requireUser();
      return json({ user: await withAreas(await updateProfile(actor.id, await body(request))) });
    }
    if (path === "auth/pin" && method === "POST") { await rateLimit(request, "auth", 10); return json({ user: await withAreas(await loginPin(await body(request))) }); }
    if (["auth/login", "auth/register"].includes(path) && method === "POST") {
      await rateLimit(request, "auth", 10);
      return json({ user: await withAreas(await (path.endsWith("login") ? login : register)(await body(request))) });
    }
    if (path === "auth/logout" && method === "POST") { await logout(); return json({ ok: true }); }
    if (["auth/forgot", "auth/reset"].includes(path) && method === "POST") {
      await rateLimit(request, "recovery", 5);
      return json(await (path === "auth/forgot" ? requestReset : resetPassword)(await body(request)));
    }

    if (parts[0] === "tables" && parts[1] === "resolve" && parts[2] && method === "GET") {
      await rateLimit(request, "tables", 120);
      const [table, actor] = await Promise.all([
        db.diningTable.findUnique({ where: { qrToken: parts[2] }, include: { attentions: { where: { closedAt: null }, select: { id: true, waiterId: true, status: true } } } }),
        currentUser()
      ]);
      assert(table?.active, 404, "Mesa no disponible");
      const attention = table.attentions[0];
      // «mine»: quien mira la carta es el mozo de esta atención (o administración) y su pedido va directo a cocina.
      const mine = Boolean(attention && actor && (["ADMIN", "SUPERVISOR"].includes(actor.role) || (actor.role === "WAITER" && attention.waiterId === actor.id)));
      const otherWaiter = Boolean(attention && actor?.role === "WAITER" && attention.waiterId !== actor.id);
      return json({ name: table.name, zone: table.zone, open: Boolean(attention), ordering: attention?.status === "OPEN", mine, otherWaiter, id: mine ? table.id : undefined });
    }
    if (path === "tables" && method === "GET") { const actor = await requireUser(["ADMIN", "WAITER", "CASHIER"]); return json({ tables: await tableList(actor) }); }
    if (path === "tables/zones" && method === "GET") { await requireUser(["ADMIN"]); return json({ zones: await activeZones() }); }
    if (path === "tables" && method === "POST") {
      const actor = await requireUser(["ADMIN"]);
      const data = tableInput.parse(await body(request));
      const table = await serial(async tx => {
        const zone = await tableZone(tx, data.zone);
        const result = await tx.diningTable.create({ data: { ...data, zoneId: zone.id, qrToken: randomBytes(24).toString("base64url") } });
        await tx.auditLog.create({ data: { actorId: actor.id, action: "table.create", resource: result.id } });
        await event(tx, "table.created", result.id, "Mesa registrada", []); return result;
      });
      return json(table, 201);
    }
    if (parts[0] === "tables" && parts.length >= 2) {
      const id = z.cuid().parse(parts[1]);
      if (parts.length === 2 && method === "PATCH") {
        const actor = await requireUser(["ADMIN"]);
        const data = parsePatch(tableInput, await body(request));
        const table = await serial(async tx => {
          if (data.active === false) assert(!await tx.attention.findFirst({ where: { tableId: id, closedAt: null } }), 409, "Cierra la atención antes de desactivar la mesa");
          const current = await tx.diningTable.findUnique({ where: { id }, select: { zone: true } });
          assert(current, 404, "Mesa no encontrada");
          // Mantener la zona actual no exige que siga activa; moverla a otra, sí.
          const zone = data.zone && data.zone !== current.zone ? await tableZone(tx, data.zone) : null;
          const result = await tx.diningTable.update({ where: { id }, data: { ...data, ...(zone ? { zoneId: zone.id } : {}), version: { increment: 1 } } });
          await tx.auditLog.create({ data: { actorId: actor.id, action: "table.update", resource: id } }); return result;
        });
        return json(table);
      }
      if (parts[2] === "open" && method === "POST") return json(await openTable(id, await requireUser(["ADMIN", "WAITER"])), 201);
      if (parts[2] === "close" && method === "POST") return json(await closeTable(id, await requireUser(["ADMIN", "CASHIER", "WAITER"]), z.object({ attentionId: z.cuid().optional() }).parse(await body(request)).attentionId));
      // «Tomar pedido»: solo el mozo de la atención (o administración) recibe la carta de la mesa; el token del QR
      // va en la redirección y no en el listado de mesas.
      if (parts[2] === "take-order" && method === "GET") {
        const actor = await requireUser(["ADMIN", "SUPERVISOR", "WAITER"]);
        const table = await db.diningTable.findUnique({ where: { id }, include: { attentions: { where: { closedAt: null }, select: { waiterId: true } } } });
        const attention = table?.attentions[0];
        assert(table?.active && attention && (actor.role !== "WAITER" || attention.waiterId === actor.id), 404, "Mesa no encontrada");
        return new Response(null, { status: 303, headers: { Location: `/carta?mesa=${encodeURIComponent(table.qrToken)}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
      }
      if (parts[2] === "qr" && method === "GET") {
        await requireUser(["ADMIN", "WAITER"]);
        const table = await db.diningTable.findUniqueOrThrow({ where: { id } });
        const url = `${origin()}/carta?mesa=${table.qrToken}`;
        return new Response(await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 2 }), { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "no-store" } });
      }
      if (parts[2] === "rotate-qr" && method === "POST") {
        const actor = await requireUser(["ADMIN"]);
        const result = await serial(async tx => {
          const updated = await tx.diningTable.update({ where: { id }, data: { qrToken: randomBytes(24).toString("base64url"), version: { increment: 1 } } });
          await tx.auditLog.create({ data: { actorId: actor.id, action: "table.rotate-qr", resource: id } });
          await event(tx, "table.qr.rotated", id, "QR de mesa rotado", []);
          return updated;
        });
        return json(result);
      }
    }

    if (path === "catalog" && method === "GET") {
      await requireUser(["ADMIN"]);
      return json({ categories: await db.category.findMany({ orderBy: { position: "asc" } }), products: await db.product.findMany({ orderBy: { name: "asc" }, include: { recipe: true } }), stations: await db.kitchenStation.findMany({ where: { active: true } }) });
    }
    if (path === "categories" && method === "POST") {
      const actor = await requireUser(["ADMIN"]);
      const data = z.object({ name: z.string().trim().min(2).max(80), position: z.number().int().min(0).optional() }).parse(await body(request));
      // Nombre único sin distinguir mayúsculas («Bebidas» y «bebidas» serían la misma categoría en la carta).
      // Sin orden indicado, la nueva va al final (antes todas quedaban en 0 y el orden era arbitrario).
      const result = await serial(async tx => {
        assert(!await tx.category.findFirst({ where: { name: { equals: data.name, mode: "insensitive" } } }), 409, `Ya existe la categoría «${data.name}»`);
        const last = await tx.category.aggregate({ _max: { position: true } });
        const created = await tx.category.create({ data: { name: data.name, position: data.position ?? (last._max.position ?? -1) + 1 } });
        await tx.auditLog.create({ data: { actorId: actor.id, action: "category.create", resource: created.id } });
        await event(tx, "category.updated", "catalog", "Categoría creada", []);
        return created;
      });
      await invalidateMenu(); return json(result, 201);
    }
    if (parts[0] === "product-photos" && parts.length === 2 && method === "GET") {
      return await productPhoto(z.cuid().parse(parts[1]), currentUser);
    }
    if ((path === "products" && method === "POST") || (parts[0] === "products" && parts.length === 2 && method === "PATCH")) {
      const actor = await requireUser(["ADMIN"]);
      const id = method === "PATCH" ? z.cuid().parse(parts[1]) : null;
      if (isProductUpload(request)) await rateLimit(request, "product-photo", 20);
      return json(await saveProduct(id, await productRequest(request), actor), id ? 200 : 201);
    }

    if (path === "orders" && method === "POST") {
      await rateLimit(request, "orders", 30);
      const actor = await currentUser();
      return json(await createOrder(await body(request), request.headers.get("idempotency-key"), actor?.role === "CUSTOMER" ? actor.id : undefined, actor), 201);
    }
    if (path === "orders" && method === "GET") {
      const actor = await requireUser();
      const orders = await listPanelOrders(actor);
      return json({ orders: orders.map(o => viewFor(o, actor, actor.role !== "CUSTOMER")) });
    }
    if (parts[0] === "orders" && parts[1]) {
      const id = z.cuid().parse(parts[1]);
      if (parts.length === 3 && parts[2] === "payment-balance" && method === "GET") return json(await paymentBalance(id, await requireUser(["ADMIN", "CASHIER"])));
      if (parts.length === 2 && method === "GET") { const actor = await currentUser(); return json({ order: viewFor(await accessibleOrder(id, actor, token(request)), actor, false) }); }
      if (parts[2] === "edit" && method === "POST") return json({ order: await editPendingOrder(id, await body(request), await requireUser(["ADMIN", "WAITER"])) });
      if (parts[2] === "transition" && method === "POST") {
        const actor = await requireUser(["ADMIN", "WAITER", "KITCHEN"]);
        const data = transitionInput.parse(await body(request));
        return json({ order: await changeOrder(id, data.action, data.version, data.reason, actor) });
      }
      if (parts[2] === "payments" && method === "POST") return json(await payOrder(id, await body(request), request.headers.get("idempotency-key"), await requireUser(["ADMIN", "CASHIER"])), 201);
      if (parts[2] === "ticket" && method === "GET") {
        return json(await ticketData(id, await requireUser(["ADMIN", "WAITER", "CASHIER", "KITCHEN"])));
      }
      if (parts[2] === "rating" && method === "POST") {
        await rateLimit(request, "rating", 20);
        const order = await accessibleOrder(id, await currentUser(), token(request));
        assert(order.status === "DELIVERED", 409, "Solo puedes valorar pedidos entregados");
        assert(!await db.rating.findUnique({ where: { orderId: id }, select: { id: true } }), 409, "Este pedido ya fue valorado");
        const data = z.object({ score: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).default("") }).parse(await body(request));
        return json(await db.rating.create({ data: { ...data, orderId: id } }), 201);
      }
    }

    if (path === "notifications" && method === "GET") return json({ notifications: await notifications((await requireUser()).id) });
    if (parts[0] === "notifications" && parts[1] && method === "PATCH") {
      const actor = await requireUser();
      await db.notification.updateMany({ where: { id: z.cuid().parse(parts[1]), userId: actor.id }, data: { readAt: new Date() } }); return json({ ok: true });
    }

    if (path === "inventory" && method === "GET") {
      await requireUser(["ADMIN", "SUPERVISOR", "KITCHEN"]);
      return json({ ingredients: await db.ingredient.findMany({ orderBy: { name: "asc" } }), movements: await db.stockMovement.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { ingredient: { select: { name: true, unit: true } } } }) });
    }
    if (path === "inventory" && method === "POST") {
      await requireUser(["ADMIN"]);
      const data = z.object({ name: z.string().trim().min(2).max(100), unit: z.enum(["kg", "g", "L", "ml", "unidad"]), minimum: z.string().regex(/^\d{1,7}(\.\d{1,3})?$/) }).parse(await body(request));
      const actor = (await currentUser())!;
      return json(await serial(async tx => {
        const created = await tx.ingredient.create({ data });
        await tx.auditLog.create({ data: { actorId: actor.id, action: "inventory.create", resource: created.id } });
        return created;
      }), 201);
    }
    if (parts[0] === "inventory" && parts[2] === "movements" && method === "POST") {
      const actor = await requireUser(["ADMIN"]);
      const data = z.object({ quantity: z.string().regex(/^-?\d{1,7}(\.\d{1,3})?$/), reason: z.string().trim().min(5).max(300), kind: z.enum(["ENTRADA", "MERMA", "AJUSTE"]) }).parse(await body(request));
      const quantity = new Prisma.Decimal(data.quantity);
      assert(!quantity.isZero() && (data.kind !== "ENTRADA" || quantity.gt(0)) && (data.kind !== "MERMA" || quantity.lt(0)), 422, "Cantidad incompatible con el movimiento");
      const idemKey = request.headers.get("idempotency-key");
      const work = async (tx: Prisma.TransactionClient) => {
        const ingredientId = z.cuid().parse(parts[1]);
        await moveStock(tx, { ingredientId, quantity, reason: data.reason, kind: data.kind, actorId: actor.id, referenceId: request.headers.get("idempotency-key") || "manual" });
        await tx.auditLog.create({ data: { actorId: actor.id, action: "inventory.movement", resource: ingredientId } });
        await event(tx, "inventory.updated", ingredientId, "Inventario actualizado", []);
        return { ok: true };
      };
      return json(idemKey ? await operation("inventory.movement", { ingredientId: parts[1], ...data }, idemKey, actor, work) : await serial(work), 201);
    }
    if (parts[0] === "products" && parts[2] === "recipe" && method === "PUT") {
      await requireUser(["ADMIN"]);
      const items = z.array(z.object({ ingredientId: z.cuid(), quantity: z.string().regex(/^\d{1,7}(\.\d{1,3})?$/).refine(v => Number(v) > 0) })).max(100).parse(await body(request));
      assert(new Set(items.map(i => i.ingredientId)).size === items.length, 422, "Hay insumos repetidos");
      const productId = z.cuid().parse(parts[1]);
      const actor = (await currentUser())!;
      await serial(async tx => {
        if (items.length) {
          const activeCount = await tx.ingredient.count({ where: { id: { in: items.map(i => i.ingredientId) }, active: true } });
          assert(activeCount === items.length, 422, "Uno o más insumos no existen o están inactivos");
        }
        await tx.recipeItem.deleteMany({ where: { productId } });
        if (items.length) await tx.recipeItem.createMany({ data: items.map(i => ({ ...i, productId })) });
        await tx.auditLog.create({ data: { actorId: actor.id, action: "product.recipe", resource: productId } });
      });
      await invalidateMenu();
      return json({ ok: true });
    }

    if (path === "suggestions" && method === "POST") { await rateLimit(request, "feedback", 8); return json(await db.suggestion.create({ data: feedbackInput.parse(await body(request)) }), 201); }
    if (path === "claims" && method === "POST") {
      await rateLimit(request, "claims", 8);
      const provider = await configuredBusiness();
      assert(provider.name && /^\d{11}$/.test(provider.ruc) && provider.address, 503, "Falta configurar los datos del proveedor. Solicita el Libro de Reclamaciones al personal.");
      const data = claimInput.parse(await body(request));
      const access = randomBytes(32).toString("base64url");
      const claim = await db.$transaction(async tx => {
        const record = await tx.claim.create({ data: { ...data, amount: data.amount || null, accessHash: digest(access), provider } });
        await event(tx, "claim.created", record.id, `Nueva hoja #${record.number}`, await staffIds(tx, ["ADMIN"]));
        return record;
      });
      return json({ id: claim.id, number: claim.number, access }, 201);
    }
    if (parts[0] === "claims" && parts[1] && method === "GET") {
      const claim = await db.claim.findUnique({ where: { id: z.cuid().parse(parts[1]) } });
      assert(claim && token(request) && digest(token(request)!) === claim.accessHash, 404, "Hoja no encontrada");
      const { accessHash: _, ...result } = claim; return json(result);
    }
    if (path === "feedback" && method === "GET") {
      await requireUser(["ADMIN"]);
      // Hojas sin responder: TODAS, la más antigua (la que vence antes) primero; nunca se pierden detrás de un tope.
      // Respondidas: las 100 más recientes. Cada hoja lleva su vencimiento (15 días hábiles).
      const [pending, answered, suggestions, ratings, config] = await Promise.all([
        db.claim.findMany({ where: { respondedAt: null }, orderBy: { createdAt: "asc" }, omit: { accessHash: true } }),
        db.claim.findMany({ where: { respondedAt: { not: null } }, orderBy: { createdAt: "desc" }, take: 100, omit: { accessHash: true } }),
        db.suggestion.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
        db.rating.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
        settings()
      ]);
      const holidays = holidayList(config.data.claimHolidays);
      const claims = [...pending, ...answered].map(claim => ({ ...claim, deadline: claimDeadline(claim.createdAt, new Date(), holidays) }));
      return json({ claims, suggestions, ratings });
    }
    if (parts[0] === "claims" && parts[1] && method === "PATCH") {
      const actor = await requireUser(["ADMIN"]);
      const data = z.object({ response: z.string().trim().min(10).max(4000) }).parse(await body(request));
      await db.$transaction(async tx => {
        const claimId = z.cuid().parse(parts[1]);
        const updated = await tx.claim.updateMany({ where: { id: claimId, respondedAt: null }, data: { response: data.response, respondedAt: new Date(), status: "RESPONDIDO" } });
        assert(updated.count === 1, 409, "Esta hoja de reclamación ya fue respondida");
        await event(tx, "claim.response", parts[1], "Respuesta a hoja", []);
        await tx.auditLog.create({ data: { actorId: actor.id, action: "claim.response", resource: parts[1] } });
      }); return json({ ok: true });
    }

    if (path === "users" && method === "GET") { await requireUser(["ADMIN"]); return json({ users: await db.user.findMany({ select: { id: true, name: true, email: true, role: true, active: true }, orderBy: { name: "asc" } }) }); }
    if (parts[0] === "users" && parts[1] && method === "PATCH") {
      const actor = await requireUser(["ADMIN"]);
      assert(parts[1] !== actor.id, 409, "No cambies tus propios permisos desde esta pantalla");
      const data = z.object({ role: z.enum(["ADMIN", "SUPERVISOR", "WAITER", "KITCHEN", "CASHIER", "CUSTOMER"]).optional(), active: z.boolean().optional() }).parse(await body(request));
      await serial(async tx => { await tx.user.update({ where: { id: z.cuid().parse(parts[1]) }, data: data.role === "CUSTOMER" ? { ...data, pinHash: null } : data }); await tx.session.deleteMany({ where: { userId: parts[1] } }); await tx.auditLog.create({ data: { actorId: actor.id, action: "user.permissions", resource: parts[1] } }); });
      return json({ ok: true });
    }
    if (path === "reports" && method === "GET") {
      await requireUser(["ADMIN", "SUPERVISOR", "CASHIER"]);
      const [orders, payments, byMethod, activeIngredients, refunds] = await Promise.all([
        db.order.groupBy({ by: ["status"], _count: true, _sum: { total: true } }),
        db.payment.aggregate({ _sum: { amount: true }, _count: true }),
        db.payment.groupBy({ by: ["method"], _count: true, _sum: { amount: true } }),
        db.ingredient.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
        db.refund.findMany({ include: { payment: { select: { method: true } } } })
      ]);
      return json({
        orders,
        collected: (payments._sum.amount || new Prisma.Decimal(0)).sub(refunds.reduce((sum, r) => sum.add(r.amount), new Prisma.Decimal(0))).toFixed(2),
        paymentCount: payments._count,
        byMethod: byMethod.map(m => ({ method: m.method, count: m._count, total: (m._sum.amount || new Prisma.Decimal(0)).sub(refunds.filter(r => r.payment.method === m.method).reduce((sum, r) => sum.add(r.amount), new Prisma.Decimal(0))).toFixed(2) })),
        lowStock: activeIngredients.filter(i => i.stock.lte(i.minimum))
      });
    }
    throw new HttpError(404, "Ruta no encontrada");
  } catch (error) { return failure(error); }
}
const handled = (request: Request, context: Context) => withRequest(request, () => route(request, context));
export { handled as GET, handled as POST, handled as PATCH, handled as PUT };
