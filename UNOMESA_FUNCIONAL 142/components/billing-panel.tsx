"use client";
import {BranchPackage} from "./branch-package";
import { BillingRouter, type BillingPanelProps } from "./store-billing-panel";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { type BillingInterval, type PlanCode, isPlan, isBillingInterval, planFor } from "@/lib/plans";
import { useAppPreferences } from "./app-preferences";
import {useTrialDays} from "./use-trial-days";
import { accountTrialEnd, trialDaysText, billingPresentation, managementProvider, sourceEnded, providerNeedsConfirmation, subscriptionLabel, type BillingSource } from "@/lib/billing-presentation";
import { ORIGINAL_PROVIDER_NOTICE } from "@/lib/subscription-management";
import { PlanCards } from "./plan-cards";
import { BILLING_RETURN_CHANNEL, BILLING_RETURN_EVENT, openBilling, reserveBillingWindow } from "@/lib/billing-navigation";

type PendingCheckout = { attempt_id: string; plan: PlanCode; cycle: BillingInterval; quantity: number };

function LemonBillingPanel({ restaurantId, billingSource = {} }: { restaurantId: string; billingSource?: BillingSource }) {
  const { language, t } = useAppPreferences(), en = language === "en";
  const [account, setAccount] = useState<any>(null), [interval, setInterval] = useState<BillingInterval>("month"),
    [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState(""), [verifying, setVerifying] = useState(false);
  const [changeStatus, setChangeStatus] = useState<{ next_at: string | null; pending: boolean; mode: string | null } | null>(null);
  const [statusUnavailable, setStatusUnavailable] = useState(false), [clock, setClock] = useState(Date.now());
  const [confirmation, setConfirmation] = useState<{ plan: PlanCode; interval: BillingInterval; previousPlan: PlanCode; previousInterval: BillingInterval } | null>(null);
  const [refreshError, setRefreshError] = useState(""), [refreshVersion, setRefreshVersion] = useState(0);
  const [resumeConfirmation, setResumeConfirmation] = useState(false);
  const [pendingCheckout, setPendingCheckout] = useState<PendingCheckout | null>(null);
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const resumeDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (resumeConfirmation) resumeDialog.current?.showModal(); return () => resumeDialog.current?.close(); }, [resumeConfirmation]);
  const [paymentPending, setPaymentPending] = useState(false);
  const [checkingProvider, setCheckingProvider] = useState(false);
  const [providerState, setProviderState] = useState<{ provider_status: string; refunded: boolean; can_checkout: boolean; ends_at: string | null } | null>(null);
  const [external, setExternal] = useState<'native'|'tab'|'legacy'|null>(null);
  const [blockedURL, setBlockedURL] = useState<string|null>(null); // Memory only; never storage/logs.
  const awaitingCheckout = useRef(false), closedCheckoutReturn = useRef(false);
  useEffect(() => {
    let mounted = true;
    const returned = async () => {
      setExternal(null); setBlockedURL(null);
      // A very fast close can coincide with the read started when opening.
      // Refresh after that read finishes rather than reusing its earlier result.
      await accountRead.current?.promise.catch(() => {});
      if(mounted) setRefreshVersion(value => value + 1);
    };
    window.addEventListener(BILLING_RETURN_EVENT, returned);
    let channel: BroadcastChannel | undefined;
    try { channel = new BroadcastChannel(BILLING_RETURN_CHANNEL); channel.onmessage = event => { if(event.data === 'refresh') returned(); }; } catch {}
    return () => { mounted = false; window.removeEventListener(BILLING_RETURN_EVENT, returned); channel?.close(); };
  }, []);
  const accountVersion = useRef(""), loadedCycle = useRef("");
  const accountRead = useRef<{ restaurant: string; promise: Promise<any> } | null>(null);
  const lifecycle = useRef(0);
  useEffect(() => {
    lifecycle.current++;
    accountRead.current = null;
    accountVersion.current = ""; loadedCycle.current = "";
    setPendingCheckout(null); setAccount(null); setProviderState(null); setExternal(null); setBlockedURL(null); awaitingCheckout.current = false; closedCheckoutReturn.current = false;
    return () => { lifecycle.current++; accountRead.current = null; };
  }, [restaurantId]);
  const dialog = useRef<HTMLDialogElement>(null), inFlight = useRef(false);
  useEffect(() => {
    if (!confirmation) return;
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, [confirmation]);
  useEffect(() => {
    if (!changeStatus?.next_at) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [changeStatus?.next_at]);
  const load = useCallback(async () => {
    if (accountRead.current?.restaurant === restaurantId) return accountRead.current.promise;
    const generation = lifecycle.current;
    const promise = (async () => {
      const result = await supabase.rpc("v2_account_billing", { p_restaurant: restaurantId });
      if (result.error || !result.data || result.data.id !== restaurantId) throw new Error("No se pudo cargar la suscripción. Intente nuevamente.");
      if (generation !== lifecycle.current) return result.data;
      setAccount(result.data); setRefreshError("");
      const cycle = result.data.billing_cycle || "month";
      if (loadedCycle.current !== cycle) { loadedCycle.current = cycle; setInterval(cycle); }
      const version = JSON.stringify([result.data.plan_code, cycle, result.data.subscription_status,
        result.data.billing_current_period_end, result.data.billing_cancel_at_period_end, result.data.can_write, result.data.trial_exempt]);
      if (accountVersion.current !== version) {
        accountVersion.current = version; setProviderState(null);
        window.dispatchEvent(new Event("mrmaa:billing-updated"));
      }
      if (result.data.is_owner && !result.data.trial_exempt && result.data.subscription_status === "active") {
        const state = await supabase.rpc("v2_plan_change_status", { p_restaurant: restaurantId });
        if (generation !== lifecycle.current) return result.data;
        setStatusUnavailable(Boolean(state.error || !state.data));
        setChangeStatus(state.error ? null : state.data);
        setClock(Date.now());
      } else { setChangeStatus(null); setStatusUnavailable(false); }
      return result.data;
    })();
    accountRead.current = { restaurant: restaurantId, promise };
    try { return await promise; }
    finally { if (accountRead.current?.promise === promise) accountRead.current = null; }
  }, [restaurantId]);
  async function refreshProvider() {
    if (inFlight.current) return;
    // Other team members may refresh their local view, but only the owner can
    // reconcile billing with the provider through the authenticated endpoint.
    if (!account?.is_owner) {
      setError(""); setNotice("");
      try { await accountRead.current?.promise.catch(() => {}); await load(); setNotice(en ? "Account status refreshed. Only the owner can verify billing with the payment provider." : "Estado de la cuenta actualizado. Solo el propietario puede verificar los pagos con el proveedor de pago."); }
      catch { setError(en ? "Could not refresh the account." : "No se pudo actualizar la cuenta."); }
      return;
    }
    inFlight.current = true; setBusy(true); setCheckingProvider(true); setError(""); setNotice(""); setProviderState(null);
    const generation = lifecycle.current;
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      if (!token) throw new Error(en ? "Sign in again." : "Inicie sesión nuevamente.");
      const response = await fetch("/api/billing/refresh", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ restaurant_id: restaurantId, language }) });
      const result = await response.json();
      if (!response.ok) throw new Error(`${result.error || (en ? "Could not verify billing." : "No se pudieron verificar los pagos.")}${result.reference ? ` (${en ? "Reference" : "Referencia"}: ${result.reference})` : ""}`);
      await accountRead.current?.promise.catch(() => {});
      const updated = await load();
      if (generation !== lifecycle.current) return;
      if (result.verified === true) {
        setProviderState(result);
        // The terminal marker can change independently of the paid period and plan.
        window.dispatchEvent(new Event("mrmaa:billing-updated"));
        setRefreshVersion(version => version + 1);
        const name = result.provider === "stripe" || manager === "stripe" ? "Stripe" : "Lemon Squeezy";
        setNotice((en ? "Status updated and verified with " : "Estado actualizado y verificado con ") + name + ".");
        if (updated.subscription_status === "active") { awaitingCheckout.current = false; setPaymentPending(false); setVerifying(false); }
      } else if (result.reason === "exempt") {
        setNotice(en ? "Account updated. This restaurant is exempt from payment; no payment verification is needed." : "Cuenta actualizada. Este restaurante está exento de pago; no necesita verificación con el proveedor de pago.");
      } else {
        setNotice(en ? "There is no paid subscription linked yet. If you just paid, confirmation is still pending; do not pay again." : "Todavía no hay una suscripción de pago vinculada. Si acaba de pagar, falta recibir la confirmación; no vuelva a pagar.");
      }
    } catch (failure) { if (generation === lifecycle.current) setError(failure instanceof Error ? failure.message : (en ? "Could not verify the status." : "No se pudo verificar el estado.")); }
    finally { if (generation === lifecycle.current) { setCheckingProvider(false); setBusy(false); } inFlight.current = false; }
  }
  useEffect(() => {
    let cancelled = false, refreshing = false, timer: ReturnType<typeof setTimeout> | undefined;
    // A return link is only a request to refresh. It never proves payment.
    let returned = awaitingCheckout.current || (!closedCheckoutReturn.current && ["success", "return"].includes(new URLSearchParams(window.location.search).get("billing") || ""));
    let started = Date.now(), confirmed = false;
    setPaymentPending(returned); setVerifying(returned); setRefreshError("");
    const refresh = async () => {
      if (cancelled || refreshing || document.visibilityState === "hidden") return;
      if (timer) clearTimeout(timer);
      refreshing = true;
      try {
        const data = await load();
        if (cancelled) return;
        let pending = returned && !data.trial_exempt && data.subscription_status !== "active";
        if (pending && data.is_owner) {
          const source = await supabase.rpc("v2_billing_source", { p_restaurant: restaurantId });
          if (cancelled) return;
          // The provider handoff projection checks the paid period, terminal proof
          // and outstanding checkouts. Closing a tab alone proves none of these.
          if (!source.error && source.data && sourceEnded(source.data) === true && source.data.checkout_pending !== true) {
            awaitingCheckout.current = false;
            returned = false;
            pending = false;
            window.dispatchEvent(new Event("mrmaa:billing-updated"));
          }
        }
        setPaymentPending(pending);
        setVerifying(pending && Date.now() - started < 60000);
        if (returned && data.subscription_status === "active" && !confirmed) {
          confirmed = true; awaitingCheckout.current = false;
          setNotice(en ? "Your payment is confirmed and your subscription is active." : "Su pago está confirmado y su suscripción está activa.");
          // Select the verified paid cycle, even if the trial had the same cycle.
          setInterval(data.billing_cycle || "month");
        }
        if (Date.now() - started < 120000) {
          timer = setTimeout(refresh, pending && Date.now() - started < 60000 ? 3000 : 15000);
        }
      } catch { if (!cancelled) { setVerifying(false); setRefreshError("No se pudo cargar la suscripción. Intente nuevamente."); } }
      finally { refreshing = false; }
    };
    const onReturn = () => { if (document.visibilityState !== "hidden") { started = Date.now(); void refresh(); } };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    void refresh();
    return () => {
      cancelled = true; if (timer) clearTimeout(timer);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [load, en, refreshVersion, restaurantId]);
  async function redirect(action: "checkout" | "reopen" | "portal" | "change" | "resume", plan?: PlanCode, confirmed = confirmation) {
    if (inFlight.current) return;
    if (action === "change" && (!confirmed || !plan)) return;
    inFlight.current = true;
    // Reserve before the first await so Safari does not block the new tab.
    const paymentTab = action === 'resume' ? null : reserveBillingWindow(en);
    let opened = false;
    setBlockedURL(null);
    const targetInterval = action === "change" ? confirmed!.interval : interval;
    setConfirmation(null); setResumeConfirmation(false);
    setBusy(true); setError(""); setNotice("");
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      if (!token) throw new Error("Inicie sesión nuevamente.");
      const response = await fetch(`/api/billing/${action === "reopen" ? "checkout" : action}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(action === "reopen" ? { restaurant_id: restaurantId, resume_checkout: true, language } : { restaurant_id: restaurantId, plan, interval: targetInterval, language,
          ...(action === "resume" ? { confirmed: true } : {}),
          ...(action === "change" ? { confirmed: true, expected_plan: confirmed!.previousPlan, expected_interval: confirmed!.previousInterval } : {}) }) });
      const result = await response.json();
      if (!response.ok) {
        if (action === "change") await load().catch(() => {});
        if ((action === "checkout" || action === "reopen") &&
          ["WEB_CHECKOUT_OFFER_OPEN", "WEB_CHECKOUT_REVIEW", "WEB_CHECKOUT_CLOSED"].includes(result.code)) {
          window.dispatchEvent(new Event("mrmaa:billing-updated"));
          if (result.code === "WEB_CHECKOUT_CLOSED") {
            awaitingCheckout.current = false;
            closedCheckoutReturn.current = true;
            setPaymentPending(false); setVerifying(false); setRefreshVersion(value => value + 1);
            setNotice(en ? "Your previous checkout has closed. Refresh the status to see your available options." : "El pago anterior está cerrado. Pulse Actualizar estado para ver las opciones disponibles.");
            return;
          }
        }
        throw new Error(`${result.error || (en ? "Payment request failed." : "Falló la solicitud de pago.")}${result.reference ? ` (${en ? "Reference" : "Referencia"}: ${result.reference})` : ""}`);
      }
      if (action === "resume") {
        setVerifying(true);
        for (let attempt = 0; attempt < 15; attempt++) {
          const updated = await load();
          if (updated.subscription_status === "active" && updated.billing_cancel_at_period_end === false) {
            setVerifying(false);
            setNotice(en ? "Automatic renewal reactivated for your current plan." : "Renovación automática reactivada para su plan actual.");
            window.dispatchEvent(new Event("mrmaa:billing-updated"));
            return;
          }
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
        setVerifying(false);
        setNotice(en ? "Reactivation requested. Confirmation is pending; refresh the status shortly." : "Reactivación solicitada. Falta recibir la confirmación; actualice el estado en unos momentos.");
        return;
      }
      if (result.next_at) setChangeStatus(previous => ({ next_at: result.next_at, pending: false, mode: previous?.mode || null }));
      if (action === "change" && !result.url && plan) {
        setVerifying(true);
        for (let attempt = 0; attempt < 15; attempt++) {
          const updated = await load();
          if (updated.plan_code === plan && updated.billing_cycle === targetInterval) {
            setVerifying(false);
            setNotice(en ? "Your subscription was updated successfully." : "Su suscripción se actualizó correctamente.");
            window.dispatchEvent(new Event("mrmaa:billing-updated"));
            return;
          }
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
        throw new Error("El cambio fue solicitado y todavía se está verificando. Revise nuevamente en unos momentos.");
      }
      const destination = await openBilling(result.url, paymentTab);
      opened = destination !== 'blocked';
      const checkout = action === 'checkout' || action === 'reopen';
      if (checkout) window.dispatchEvent(new Event('mrmaa:billing-updated'));
      if(destination === 'blocked') { setBlockedURL(result.url); return; }
      setExternal(destination);
      awaitingCheckout.current = checkout;
      setRefreshVersion(value => value + 1);
    } catch (failure) { setVerifying(false); setError(failure instanceof Error ? failure.message : "No se pudo abrir el pago. Intente nuevamente."); }
    finally { if(!opened) paymentTab?.close(); setBusy(false); inFlight.current = false; }
  }
  async function cancelPendingCheckout(confirmation?: PendingCheckout) {
    if (inFlight.current || !canCancelCheckout) return;
    const generation = lifecycle.current;
    inFlight.current = true;
    setBusy(true); setError(""); setNotice(""); setPendingCheckout(null);
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      if (generation !== lifecycle.current) return;
      if (!token) throw new Error();
      const response = await fetch("/api/billing/checkout/cancel", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ restaurant_id: restaurantId, confirmed: !!confirmation, attempt_id: confirmation?.attempt_id }),
      });
      const result = await response.json();
      if (generation !== lifecycle.current) return;
      if (!response.ok || result?.provider !== "stripe") throw new Error();
      if (result.closed === true && result.can_checkout === true) {
        awaitingCheckout.current = false;
        closedCheckoutReturn.current = true;
        setExternal(null); setBlockedURL(null); setVerifying(false); setPaymentPending(false);
        setProviderState(null);
        setNotice(en ? "The payment link is closed. You can choose another plan." : "El enlace de pago se cerró. Ya puede elegir otro plan.");
        setRefreshVersion(v => v + 1);
        window.dispatchEvent(new Event("mrmaa:billing-updated"));
        return;
      }
      if (confirmation || typeof result.attempt_id !== "string" || !result.attempt_id ||
          !isPlan(result.plan) || !isBillingInterval(result.cycle) ||
          !Number.isSafeInteger(result.quantity) || result.quantity < 1) throw new Error();
      setPendingCheckout(result);
    } catch {
      if (generation !== lifecycle.current) return;
      setError(en ? "We couldn't confirm the link is closed. Refresh the status before trying another payment."
        : "No pudimos confirmar el cierre del enlace. Pulse Actualizar estado antes de intentar otro pago.");
      window.dispatchEvent(new Event("mrmaa:billing-updated"));
    } finally {
      if (generation === lifecycle.current) setBusy(false);
      inFlight.current = false;
    }
  }
  async function refreshPackage() {
    // An open checkout can change the provider without changing the account’s plan.
    window.dispatchEvent(new Event("mrmaa:billing-updated"));
    return load();
  }
  const trialDays = useTrialDays(accountTrialEnd(account));
  const presentation = billingPresentation(account || {});
  const manager = managementProvider(billingSource);
  const webSource = billingSource.provider === "lemon_squeezy" || billingSource.provider === "stripe";
  const processor = manager === "stripe" ? "Stripe" : "Lemon Squeezy";
  const priorWebPurchase = (manager === "lemon_squeezy" || manager === "stripe") &&
    (billingSource.has_subscription === true || billingSource.previous_provider === manager);
  const providerBlocksCheckout = providerNeedsConfirmation(account||{},billingSource) ||
    (account?.subscription_status !== "active" && providerState?.can_checkout === false);
  const subscriptionEnded = providerState ? providerState.can_checkout === true
    : sourceEnded(billingSource) === true && priorWebPurchase;
  const canOpenPortal = priorWebPurchase || (billingSource.has_subscription !== false &&
    Boolean(account?.subscription_status === "active" || account?.billing_current_period_end || providerState));
  const canCancel = canOpenPortal && !subscriptionEnded && !account?.billing_cancel_at_period_end &&
    (account?.subscription_status === "active" || account?.subscription_status === "past_due");
  const portalLabel = canCancel ? (en ? "Cancel subscription" : "Cancelar suscripción")
    : subscriptionEnded ? (en ? "View past payments" : "Ver pagos anteriores")
    : (en ? "Manage subscription" : "Gestionar suscripción");
  const status = subscriptionLabel(account || {},billingSource,en);
  const webCheckoutPending = billingSource.checkout_pending === true;
  const canCancelCheckout = Boolean(webCheckoutPending && manager === "stripe" && billingSource.provider === "stripe" &&
    billingSource.resume_checkout && !billingSource.payment_pending && account?.is_owner && !account.trial_exempt &&
    !["active", "past_due"].includes(account.subscription_status));
  useEffect(() => {
    if (!canCancelCheckout) { setPendingCheckout(null); return; }
    const element = cancelDialog.current;
    if (pendingCheckout && element) element.showModal();
    return () => element?.close();
  }, [pendingCheckout, canCancelCheckout]);
  const otherCheckoutPending = webCheckoutPending && !webSource;
  // A previous payment or a public build setting does not establish the mode of a new checkout.
  const subscriptionMode = !subscriptionEnded && webSource &&
    billingSource.has_subscription === true ? billingSource.mode : null;
  const changeWait = subscriptionMode === "test" ? (en ? "1 minute (test mode)" : "1 minuto (modo de prueba)")
    : subscriptionMode === "live" ? (en ? "24 hours" : "24 horas") : null;
  const coolingDown = Boolean(changeStatus?.next_at && Date.parse(changeStatus.next_at) > clock);
  const changeDisabled = webCheckoutPending || (account?.subscription_status === "active" && (statusUnavailable || !changeStatus || changeStatus.pending || coolingDown));
  const dateText = (date: string) => new Intl.DateTimeFormat(en ? "en-US" : "es-GT", { dateStyle: "medium", timeStyle: "medium" }).format(new Date(date));
  const offerText = (plan: PlanCode, cycle: BillingInterval) => `${planFor(plan).name} · US$${cycle === "year" ? planFor(plan).annual : planFor(plan).monthly} ${cycle === "year" ? (en ? "/ year" : "/ año") : (en ? "/ month" : "/ mes")}`;
  return <section className="moduleCard billingPanel" translate="no">
    <div className="moduleTitle"><div><h2>{en ? "Plan and subscription" : "Plan y suscripción"}</h2>
      <p>{priorWebPurchase
        ? (subscriptionEnded
          ? (en?"Previous subscription: UnoMesa website · " + processor:"Suscripción anterior: web de UnoMesa · " + processor)
          : (en?"Purchased through: UnoMesa website · " + processor:"Contratada en: web de UnoMesa · " + processor))
        : (en?"Review the total and the billing frequency before confirming your payment.":"Revise el total y la frecuencia de cobro antes de confirmar el pago.")}</p>
      {trialDays > 0 && <p><b>{trialDaysText(trialDays,en)}</b></p>}
      {priorWebPurchase && <p>{ORIGINAL_PROVIDER_NOTICE[en ? 1 : 0]}</p>}
      {subscriptionEnded&&<p>{en?'Renew this restaurant’s subscription on the UnoMesa website.':'Renueva la suscripción de este restaurante en la web de UnoMesa.'}</p>}
      {webCheckoutPending&&<p role="status">{en?'A checkout is awaiting confirmation. Check your payment status before subscribing again.':'Hay una contratación pendiente de confirmación. Comprueba el estado del pago antes de suscribirte de nuevo.'}</p>}
      {otherCheckoutPending&&<p>{en?'If you were charged for an earlier checkout in another store, contact UnoMesa support with your receipt.':'Si te cobraron un intento anterior en otra tienda, contacta a soporte de UnoMesa con tu comprobante.'}</p>}
    </div>{subscriptionMode === "test" && <span className="billingTestBadge">{en ? "Test subscription" : "Suscripción de prueba"}</span>}</div>
    {error && <p className="error" role="alert">{en ? t(error) : error}</p>}
    {refreshError && <p className="error" role="alert">{en ? t(refreshError) : refreshError}</p>}
    {notice && <p className="success" role="status">{notice}</p>}
    {external && <p className="billingPending" role="status">{external === 'native'
      ? (en ? 'Tap Done in the payment window to return here. Your subscription will refresh automatically.' : 'Pulse Listo en la ventana de pagos para regresar aquí. Su suscripción se actualizará automáticamente.')
      : external === 'legacy' ? (en ? 'Return to UnoMesa after finishing in your browser. Update the iOS app to get an in-app Done button.' : 'Vuelva a UnoMesa al terminar en el navegador. Actualice la app iOS para tener el botón Listo dentro de la app.')
      : (en ? 'Billing opened in another tab. Close it when finished to return here; your subscription will refresh.' : 'Los pagos se abrieron en otra pestaña. Ciérrela al terminar para regresar aquí; su suscripción se actualizará.')}</p>}
    {blockedURL && <p className="billingPending" role="status">{en ? 'Your browser blocked the payment window. ' : 'El navegador bloqueó la ventana de pagos. '}<a href={blockedURL} target="_blank" rel="noopener noreferrer" onClick={() => {setExternal('tab');awaitingCheckout.current = account?.subscription_status !== 'active';setRefreshVersion(v=>v+1)}}>{en ? 'Open secure billing' : 'Abrir pagos seguros'}</a></p>}
    {verifying && <p role="status">{en ? "Verifying payment…" : "Verificando el pago…"}</p>}
    {paymentPending && !verifying && <p className="billingPending" role="status">{en ? "We are still awaiting payment confirmation. If you were already charged, do not pay again. Refresh the status or contact support@unomesa.com with your receipt." : "Todavía esperamos la confirmación del pago. Si ya le cobraron, no vuelva a pagar. Actualice el estado o contacte a support@unomesa.com con su comprobante."}</p>}
    {webCheckoutPending && webSource && billingSource.payment_pending !== true && account?.is_owner && !account.trial_exempt && <>
      <p>{en ? "If you already approved payment, select Refresh status. If you closed checkout before paying, you can reopen the same offer." : "Si ya autorizó el pago, pulse Actualizar estado. Si cerró la ventana antes de pagar, puede reabrir la misma oferta."}</p>
      <button type="button" className="secondary" disabled={busy} onClick={() => void redirect("reopen")}>{en ? "Reopen pending checkout" : "Reabrir pago pendiente"}</button>
      {canCancelCheckout && <button type="button" className="secondary" aria-haspopup="dialog" disabled={busy} onClick={() => void cancelPendingCheckout()}>
        {en ? "Cancel checkout and choose another plan" : "Cancelar pago y elegir otro plan"}
      </button>}
    </>}
    {!account?.trial_exempt && <button type="button" className="secondary" disabled={busy || !account} onClick={() => void refreshProvider()}>{checkingProvider ? (en ? "Checking payment…" : "Consultando el pago…") : (en ? "Refresh status" : "Actualizar estado")}</button>}
    {providerState?.refunded && <p className="billingPending">{en ? "The payment was refunded. A refund does not necessarily end the provider subscription; its verified status determines whether a new plan can be purchased." : "El pago fue reembolsado. El reembolso no necesariamente finaliza la suscripción del proveedor; su estado verificado determina si ya puede contratar otro plan."}</p>}
    {providerBlocksCheckout && <p className="billingPending">{en ? "Review your renewal or pending payment with your payment provider." : "Revisa tu renovación o el pago pendiente con tu proveedor de pago."}{providerState?.ends_at && <> {en ? "Provider end date: " : "Fecha final en el proveedor: "}{dateText(providerState.ends_at)}</>}</p>}
    {account && <>
      {!webCheckoutPending&&!providerBlocksCheckout&&<BranchPackage account={account} restaurantId={restaurantId} refresh={refreshPackage}/>}
      <p><strong>{account.subscription_status === "active" ? (en ? "Current plan: " : "Plan actual: ") : (en ? "Selected plan: " : "Plan seleccionado: ")}{planFor(account.plan_code).name}</strong> · {status}</p>
      {presentation.end !== null && <p>{presentation.paid
        ? (presentation.ended ? (en ? "Paid period ended: " : "El período pagado terminó: ") : (en ? "Paid through: " : "Período pagado hasta: "))
        : (presentation.ended ? (en ? "Trial ended: " : "Su prueba terminó: ") : (en ? "Trial ends: " : "Su prueba termina: "))}{new Intl.DateTimeFormat(en ? "en-US" : "es-GT", { dateStyle: "medium", timeStyle: "short" }).format(new Date(presentation.end))}</p>}
      {presentation.renewal && <p>{presentation.renewal === 'through-period'
        ? (en ? "Renewal canceled. Access continues through the paid period." : "Renovación cancelada. El acceso continúa hasta terminar el período pagado.")
        : (en ? "Automatic renewal is canceled. Choose a plan to subscribe again once the previous subscription has ended." : "La renovación automática está cancelada. Elija un plan para contratarlo nuevamente cuando termine la suscripción anterior.")}</p>}
      {!account.is_owner ? <p>{en ? "Only the main administrator can manage billing." : "Solo el administrador principal puede gestionar los pagos."}</p>
        : account.trial_exempt ? <p>{en ? "This restaurant and its invited users have Advanced at no charge, with their assigned roles." : "Este restaurante y sus usuarios invitados tienen Advanced sin pagos, con sus permisos asignados."}</p> : <>
          {!webCheckoutPending && presentation.renewal === 'through-period' && <button type="button" className="primary" disabled={busy || verifying} onClick={() => setResumeConfirmation(true)}>{en ? "Reactivate current plan" : "Reactivar plan actual"}</button>}
          {(subscriptionEnded || (account.subscription_status === "cancelled" && presentation.paid && presentation.ended)) && !webCheckoutPending && !providerBlocksCheckout && <div className="billingRestart">
            <p><strong>{offerText(account.plan_code, interval)}</strong></p>
            <button type="button" className="primary" disabled={busy || verifying || paymentPending} onClick={() => void redirect("checkout", account.plan_code)}>{en ? "Pay now" : "Pagar ahora"}</button>
            <p>{en ? "Keep this plan, or choose another below. Your restaurant data stays in the same account." : "Conserve este plan o elija otro abajo. Los datos de su restaurante permanecen en la misma cuenta."}</p>
          </div>}
          {canOpenPortal && <button type="button" className="secondary" disabled={busy || verifying} onClick={() => void redirect("portal")}>{portalLabel}</button>}
          {account.subscription_status !== "active" && <p>{en ? `${presentation.paid || providerState ? "Choose a plan and select Pay now to subscribe again after your previous subscription ends." : presentation.trialEnded ? "Your free trial has ended." : "Your trial lasts 10 days without a card."} If you activate a paid plan now, the paid period starts immediately. Annual billing is one payment for 12 months.` : `${presentation.paid || providerState ? "Elija un plan y pulse Pagar ahora para contratarlo nuevamente cuando finalice su suscripción anterior." : presentation.trialEnded ? "Su prueba gratuita ya terminó." : "Su prueba dura 10 días sin tarjeta."} Si activa un plan de pago ahora, el período pagado comienza de inmediato. El pago anual cubre 12 meses en un solo cobro.`}</p>}
          {account.subscription_status !== "active" && <details className="billingHelp"><summary>{en ? "Help choosing a plan" : "Ayuda para elegir un plan"}</summary><p>{manager === "stripe" ? (en
            ? "If you picked the wrong plan, close the unpaid link with Cancel checkout and choose another plan. If you approved payment, refresh the status first."
            : "Si eligió un plan equivocado, pulse Cancelar pago y elegir otro plan para cerrar el enlace sin pagar. Si ya autorizó el pago, primero pulse Actualizar estado.")
            : en ? "One checkout stays open for the selected plan, billing interval and number of locations. You can return to the same offer before paying. To choose a different offer, wait for the unused link to expire, then select Reopen pending checkout to check whether it has closed." : "Queda abierto un pago para el plan, la periodicidad y la cantidad de sucursales que elija. Puede volver a esa oferta antes de pagar. Si prefiere otra, espere a que venza el enlace sin utilizar y pulse Reabrir pago pendiente para comprobar si ya se cerró."}</p></details>}
          {account.subscription_status === "active" && <div className="billingChangeStatus" role="status">
            {changeWait && <p><strong>{en ? `After a successful change, the next plan change is available in ${changeWait}.` : `Después de cambiar de plan o periodicidad, podrá hacer otro cambio en ${changeWait}.`}</strong></p>}
            {coolingDown && <p><strong>{en ? "Next change available: " : "Próximo cambio disponible: "}</strong>{dateText(changeStatus!.next_at!)}</p>}
            {changeStatus?.pending && <p>{en ? "A change is awaiting verification. Refresh the status. Do not repeat the payment; contact support if this persists." : "Hay un cambio pendiente de verificación. Actualice el estado. No repita el pago; si persiste, contacte a soporte."}</p>}
            {statusUnavailable && <p className="error">{en ? "We could not check when you can change plans. Select Refresh status to try again." : "No pudimos comprobar cuándo puede cambiar de plan. Pulse Actualizar estado para reintentar."}</p>}
          </div>}
          {providerBlocksCheckout || otherCheckoutPending ? null : account.subscription_status === "past_due" && account.billing_current_period_end ? <p>{en ? "Resolve the pending payment before changing plans." : "Resuelva el pago pendiente antes de cambiar de plan."}</p>
            : account.branch_capacity>1 ? <p>{en?"Your package includes "+account.branch_capacity+" locations. Manage its quantity above.":"Su paquete incluye "+account.branch_capacity+" sucursales. Gestione la cantidad arriba."}</p> : <PlanCards interval={interval} onInterval={setInterval} onChoose={plan => {
              if (account.subscription_status !== "active") void redirect("checkout", plan);
              else if (!changeDisabled) setConfirmation({ plan, interval, previousPlan: account.plan_code, previousInterval: account.billing_cycle });
            }} busy={busy || verifying} selectionDisabled={changeDisabled || paymentPending} payNow={account.subscription_status !== "active"} current={account.plan_code} currentInterval={account.billing_cycle} />}
        </>}
    </>}
    {canCancelCheckout && pendingCheckout && <dialog ref={cancelDialog} className="billingConfirm" aria-labelledby="cancel-checkout-title" aria-describedby="cancel-checkout-detail" onCancel={() => setPendingCheckout(null)}>
      <h2 id="cancel-checkout-title">{en ? "Close this payment link?" : "¿Cerrar este enlace de pago?"}</h2>
      <p><strong>{planFor(pendingCheckout.plan).name} · {pendingCheckout.cycle === "year" ? (en ? "Annual" : "Anual") : (en ? "Monthly" : "Mensual")}
        {pendingCheckout.quantity > 1 && (" · " + pendingCheckout.quantity + (en ? " locations" : " sucursales"))}</strong></p>
      <p id="cancel-checkout-detail">{en
        ? "The Stripe link will stop working in every tab. Your current subscription stays the same. If you already approved the payment, go back and refresh the status."
        : "El enlace de Stripe dejará de funcionar en todas las pestañas. Su suscripción actual se mantiene. Si ya autorizó el pago, vuelva atrás y pulse Actualizar estado."}</p>
      <div className="billingConfirmActions">
        <button type="button" className="secondary" autoFocus onClick={() => setPendingCheckout(null)}>{en ? "Go back" : "Volver"}</button>
        <button type="button" className="primary" disabled={busy} onClick={() => void cancelPendingCheckout(pendingCheckout)}>{en ? "Close link and choose a plan" : "Cerrar enlace y elegir plan"}</button>
      </div>
    </dialog>}
    {resumeConfirmation && <dialog ref={resumeDialog} className="billingConfirm" aria-labelledby="resume-title" onCancel={() => setResumeConfirmation(false)}>
      <h2 id="resume-title">{en ? "Reactivate current plan" : "Reactivar plan actual"}</h2>
      <p>{en ? "This restores automatic renewal for your existing subscription, keeping its plan and billing frequency. Future charges follow your provider’s current terms." : "Se restablecerá la renovación automática de tu suscripción con el mismo plan y periodicidad. El proveedor aplicará sus condiciones vigentes a los próximos cobros."}</p>
      <div className="billingConfirmActions"><button type="button" className="secondary" autoFocus onClick={() => setResumeConfirmation(false)}>{en ? "Go back" : "Volver"}</button><button type="button" className="primary" disabled={busy || verifying} onClick={() => void redirect("resume")}>{en ? "Confirm automatic renewal" : "Confirmar renovación automática"}</button></div>
    </dialog>}
    {confirmation && <dialog ref={dialog} className="billingConfirm" aria-labelledby="billing-confirm-title" aria-describedby="billing-confirm-description" onCancel={() => setConfirmation(null)}>
      <h2 id="billing-confirm-title">{en ? "Confirm subscription change" : "Confirmar cambio de suscripción"}</h2>
      <dl><div><dt>{en ? "Current plan · catalog price" : "Plan actual · precio de catálogo"}</dt><dd>{offerText(confirmation.previousPlan, confirmation.previousInterval)}</dd></div>
        <div><dt>{en ? "New" : "Nuevo"}</dt><dd>{offerText(confirmation.plan, confirmation.interval)}</dd></div></dl>
      <p id="billing-confirm-description">{en ? "The provider may charge a prorated adjustment immediately. Changing between annual and monthly billing may reset the renewal date. A credit for unused time is not an automatic card refund." : "El proveedor puede cobrar un ajuste proporcional de inmediato. Cambiar entre anual y mensual puede modificar la fecha de renovación. Un crédito por tiempo no utilizado no es una devolución automática a su tarjeta."}</p>
      <p>{en ? "These are recurring prices before applicable taxes, not an exact quote of today's adjustment. The change applies when confirmed by the provider." : "Estos son precios recurrentes antes de impuestos aplicables, no el importe exacto del ajuste de hoy. El cambio se aplica cuando lo confirma el proveedor."}</p>
      <p>{en ? "Check your latest invoice for your current price." : "Consulta tu última factura para ver cuánto pagas actualmente."}</p>
      {changeWait && <p className="billingChangeStatus"><strong>{en ? `Your next plan change will be available in ${changeWait}.` : `Su próximo cambio estará disponible en ${changeWait}.`}</strong></p>}
      <div className="billingConfirmActions"><button type="button" className="secondary" autoFocus onClick={() => setConfirmation(null)}>{en ? "Cancel" : "Cancelar"}</button>
        <button type="button" className="primary" disabled={busy} onClick={() => void redirect("change", confirmation.plan, confirmation)}>{en ? "Confirm change" : "Confirmar cambio"}</button></div>
    </dialog>}
  </section>;
}

export function BillingPanel(props:BillingPanelProps) { return <div className="billingWorkspace"><BillingRouter key={props.restaurantId} {...props} Lemon={LemonBillingPanel}/></div>; }
