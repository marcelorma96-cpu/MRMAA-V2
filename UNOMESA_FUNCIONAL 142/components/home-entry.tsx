"use client";
import {IOSAccessGuide} from "./ios-access-guide";
import {type InvitationAccess,roleLabel} from "@/lib/team-access";
import {rememberBranch} from "@/lib/branches";
import {BranchSwitcher} from "./branch-switcher";
import { legalHref } from "@/lib/legal-routes";
import dynamic from "next/dynamic";
import {StartupLoadingProvider} from "@/components/presentation-loading";
import {markLoginOpening,clearLoginOpening} from '@/lib/launch-session';
import {EntryReady,SignedInOpening,AccessLoading} from "@/components/app-launch";
import { usePathname } from "next/navigation";
import { isAppMode, accountEntryPath, initializeAppMode, nativeAppMessage, sessionActivityStorage, APP_IDLE_LIMIT } from "@/lib/app-mode";
import { requestedAccountEntry, type PublicEntry } from "@/lib/public-entry";
import { PublicLanguage } from "@/components/public-language";
import { publicSiteOrigin, publicStructuredData } from "@/lib/public-seo";
import {LandingConnected} from "@/components/landing-connected";
import {LandingFloorPlan} from "@/components/landing-floor-plan";
import { GooglePlayDownload } from "@/components/google-play-download";
import { RegistrationConfirmation } from "./registration-confirmation";
import { BrandLogo } from "@/components/brand-logo";
import mobileLoginIcons from "@/lib/mobile-login-icons.json";
import { siteOrigin } from "@/lib/site-origin";
import { AppleSignIn } from "@/components/apple-sign-in";
import { GoogleSignIn } from "@/components/google-sign-in";
import { GoogleRegistration, googleProfileRequest } from "@/components/google-registration";
import { clearGoogleRegistrationIntent } from "@/lib/google-registration-intent";
import { enabledSocialProvider, hasOAuthMethod } from "@/lib/google-auth";
import { startLandingPixel, startRegistrationPixel, trackMetaRegistration } from "@/lib/meta-pixel";
import { startRegistrationAnalytics, trackRegistration as trackVercelRegistration } from "@/lib/registration-analytics";
import { startLandingGoogleAds, startRegistrationGoogleAds, trackGoogleAdsRegistration } from "@/lib/google-ads";
import { LandingAnalytics } from "@/components/landing-analytics";
import { confirmDiscardChanges } from "@/lib/unsaved-changes";

import { AccountAccessError, LOAD_RETRY_MESSAGE, isInvalidSessionError, readVerifiedAccount, type VerifiedAccount } from "@/lib/account-access";
import { userMessage } from "@/lib/user-message";
import { useCallback, useEffect, useRef, useState } from "react";
import type { InputHTMLAttributes } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  LayoutGrid,
  Check,
  Clock3,
  FileSpreadsheet,
  FileText,
  Settings,
  ShieldCheck,
  UserPlus,
  Users,
  Eye,
  EyeOff,
  Play,
} from "lucide-react";
import PhoneInput, { getCountries, type Country, type FlagProps } from "react-phone-number-input";
import phoneLabelsEs from "react-phone-number-input/locale/es.json";
import phoneLabelsEn from "react-phone-number-input/locale/en.json";
import { publicLocale } from "@/lib/public-locale";
import "react-phone-number-input/style.css";
import { AccountDeletionLink } from "./account-deletion-link";
import { SupportDeletionInbox } from "./support-deletion-inbox";
import { configured, supabase, signOutCurrentSession } from "@/lib/supabase";
import { ACTIVITY_KEY, ACTIVITY_EVENT, IDLE_LIMIT, remainingIdleTime } from "@/lib/session-activity";
const Dashboard = dynamic(() => import("@/components/dashboard").then(m => m.Dashboard), { loading: () => <AccessLoading text="Preparando UnoMesa…"/> });
import { SecurityCenter } from "@/components/security-center";
import { LEGAL_VERSION } from "@/components/legal-page";
import { AccessVerification } from "@/components/access-verification";
import { MfaSessionGate } from "@/components/mfa-settings";
import { SessionConnectionDialog } from "@/components/session-connection-dialog";
import { runSessionVerification, sessionTokenId } from "@/lib/session-verification";
import { isTransientReadError } from "@/lib/initial-read";
import { emailLanguage } from "@/lib/email-language";
import { appCurrency, appLanguage, useAppPreferences } from "@/components/app-preferences";

import { PLANS, PUBLIC_SIGNUP_ENABLED, type PlanCode, type BillingInterval } from "@/lib/plans";
import { PlanCards } from "@/components/plan-cards";
import { BillingPanel } from "@/components/billing-panel";
import { useTrialDays } from "./use-trial-days";
import { trialDaysText } from "@/lib/billing-presentation";
import { useAppleSessionAccess } from "./use-apple-session-access";

function trackRegistration(name: Parameters<typeof trackVercelRegistration>[0], reason?: string) {
  trackVercelRegistration(name, reason);
  trackMetaRegistration(name);
  if (name === "Registro_exitoso") trackGoogleAdsRegistration();
}

function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [visible, setVisible] = useState(false);
  const { language } = useAppPreferences();
  const label = language === "en"
    ? (visible ? "Hide password" : "Show password")
    : (visible ? "Ocultar contraseña" : "Mostrar contraseña");
  return (
    <span className="passwordInputWrap">
      <input {...props} type={visible ? "text" : "password"} />
      <button type="button" className="passwordVisibility" aria-label={label}
        title={label} aria-pressed={visible} disabled={props.disabled}
        onClick={() => setVisible(value => !value)}>
        {visible ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
      </button>
    </span>
  );
}
type Account = VerifiedAccount;
const plans = PLANS;
const INACTIVITY_LIMIT_MS = IDLE_LIMIT;

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "";
const PublicDemo = dynamic(() => import("@/components/public-demo"), { ssr: false });
const registrationCountries = getCountries();
const registrationCountry = (country: string | null): Country | "" => registrationCountries.includes(country as Country) ? country as Country : "";
const passwordIsStrong = (value: string) =>
  value.length >= 8 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value);

export default function Home({initialEntry=null,publicLanguage="en"}:{initialEntry?:PublicEntry|null;publicLanguage?:"en"|"es"}) {
  const pathname = usePathname();
  const appEntry = pathname === "/mobile", dedicatedLogin = pathname === "/login";
  // /mobile renders the branded account entry from its first server render.
  // Private content is mounted only inside the unchanged security gate.
  const [entry, setEntry] = useState<PublicEntry | null>(appEntry ? "login" : initialEntry);
  const [publicVisitor, setPublicVisitor] = useState(false);
  const navigation = useRef(0);
  useEffect(() => {
    let active = true;
    const restore = () => {
      const version = ++navigation.current;
      setPublicVisitor(false);
      initializeAppMode();
      if(isAppMode()) nativeAppMessage("appReady");
      const requested = requestedAccountEntry(window.location.search, window.location.hash) || (isAppMode() || dedicatedLogin ? "login" : null);
      if (requested) {
        setEntry(requested === "signup" && !PUBLIC_SIGNUP_ENABLED ? "login" : requested);
        return;
      }
      const restoring=document.documentElement.dataset.unomesaEntryPending==='true';
      setEntry(restoring?"login":null);
      void supabase.auth.getSession().then(({ data, error }) => {
        if (!active || version !== navigation.current) return;
        if (data.session) setEntry("login");
        else if (!error) setPublicVisitor(true);
      }).catch(() => { /* The public page never depends on an Auth response. */ });
    };
    restore();
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (active && session && event === "SIGNED_IN") {
        navigation.current++;
        setPublicVisitor(false);
        setEntry(current => current || "login");
      }
    });
    window.addEventListener("popstate", restore);
    return () => { active = false; navigation.current++; data.subscription.unsubscribe(); window.removeEventListener("popstate", restore); };
  }, []);
  function openAccount(mode: "login" | "signup") {
    navigation.current++;
    const next = mode === "signup" && !PUBLIC_SIGNUP_ENABLED ? "login" : mode;
    const url = new URL(window.location.href);
    url.searchParams.delete("login"); url.searchParams.delete("signup");
    url.searchParams.set(next, "1"); url.hash = "";
    window.history.pushState({}, "", url.pathname + url.search);
    setEntry(next);
    window.scrollTo({ top: 0 });
  }
  return <StartupLoadingProvider><EntryReady enabled={appEntry||entry!==null}/>{entry === null
    ? <PublicLanguage language={publicLanguage}><Landing analyticsEnabled={publicVisitor} startTrial={() => openAccount("signup")} login={() => openAccount("login")} /></PublicLanguage>
    : <MfaSessionGate><HomeContent initialView={entry} publicLanguage={publicLanguage} /></MfaSessionGate>}</StartupLoadingProvider>;
}

function HomeContent({ initialView = "login",publicLanguage="en" }: { initialView?: PublicEntry;publicLanguage?:"en"|"es" }) {
  const accountRequest = useRef(0);
  const activeAccountRead = useRef<{request:number; controller:AbortController}|null>(null);
  const invitationValidation = useRef(false);
  const currentUserId = useRef<string | null>(null);
  const authRevision = useRef(0);
  const retryLoad = useRef<() => Promise<void>>(async () => {});
  const retrying = useRef(false);
  const [loadFailure, setLoadFailure] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [supportAccount, setSupportAccount] = useState(false);
  const [googleRegistration, setGoogleRegistration] = useState(false);
  const [purchaseDestination, setPurchaseDestination] = useState<{owner: string; restaurant: string} | null>(null);
  const arrivedAfterPurchase = useCallback(() => setPurchaseDestination(null), []);
  const [session, setSession] = useState<Session | null>(null),
    [account, setAccount] = useState<Account | null>(null),
    [loading, setLoading] = useState(true),
    [view, setView] = useState<"landing" | "login" | "signup">(initialView),
    [selectedPlan, setSelectedPlan] = useState<PlanCode>("advanced"),
    [selectedInterval, setSelectedInterval] = useState<BillingInterval>("month"),
    [billingOpen, setBillingOpen] = useState(false),
    [needsPassword, setNeedsPassword] = useState(false),
    [passwordReason, setPasswordReason] = useState<"invite" | "reset">(
      "invite",
    ),
    [authReturnPending, setAuthReturnPending] = useState(true),
    [invitationAttempt, setInvitationAttempt] = useState(false),
    [invitationToken, setInvitationToken] = useState(""),
    [invitationAccess,setInvitationAccess] = useState<InvitationAccess|null>(null),
    [message, setMessage] = useState("");
  const appleAccess = useAppleSessionAccess(session, account);
  const {lease: sandboxLease, confirming: confirmingApplePlan} = appleAccess;
  const { language } = useAppPreferences();
  useEffect(() => {
    const returnToBilling = (event: Event) => { if(confirmDiscardChanges()) setBillingOpen(true); event.preventDefault(); };
    window.addEventListener('unomesa:billing-return', returnToBilling);
    return () => window.removeEventListener('unomesa:billing-return', returnToBilling);
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search),
      hashParams = new URLSearchParams(window.location.hash.replace(/^#/, "")),
      invited = params.get("invite") === "1",
      invitation = params.get("invitation") || "",
      resetting = params.get("reset") === "1",
      authType = hashParams.get("type");
    const supportLink = params.get("support");
    if (supportLink && /^[a-f0-9-]{36}$/i.test(supportLink)) sessionStorage.setItem("mrmaa-support-link", supportLink);
    if (params.get("login") === "1" || supportLink) setView("login");
    else if (params.get("signup") === "1") setView(PUBLIC_SIGNUP_ENABLED ? "signup" : "login");
    if (params.get("billing")) setBillingOpen(true);
    setInvitationAttempt(invited || authType === "invite");
    setInvitationToken(invitation);
    setNeedsPassword(resetting || authType === "recovery");
    if (resetting || authType === "recovery") setPasswordReason("reset");
    let cancelled = false;
    let restoring: AbortController | null = null;
    let initializationCompleted = false;
    try {
      if(sessionStorage.getItem('unomesa-access-ended')==='security') {
        sessionStorage.removeItem('unomesa-access-ended');
        setMessage('Se cerró este acceso porque la sesión no está vigente. Ingrese nuevamente.');
      }
    } catch {}
    let linkActivityRecorded = false;
    const recordLinkActivity = () => {
      if (!linkActivityRecorded && (params.has("code") || hashParams.has("access_token"))) {
        sessionActivityStorage().setItem(ACTIVITY_KEY, String(Date.now())); linkActivityRecorded = true;
      }
    };
    const completeAuthReturn = async () => {
      if (cancelled || (restoring && !restoring.signal.aborted)) return;
      const controller = new AbortController();
      restoring = controller;
      setLoading(true);
      setLoadFailure(false);
      const revision = authRevision.current;
      try {
      await runSessionVerification(controller, async () => {
      // The SDK owns both implicit and PKCE callbacks. Never exchange a
      // single-use code twice (the SDK starts processing it during creation).
      // initialize() caches its first result, including transport errors. Once
      // it settles, retry the persisted session read instead of replaying that
      // cached failure or exchanging a single-use callback code again.
      const initialized = initializationCompleted ? {error:null} : await supabase.auth.initialize();
      if (cancelled || controller.signal.aborted || revision !== authRevision.current) return;
      initializationCompleted = true;
      if (initialized.error) {
        const error = initialized.error;
        if (isTransientReadError(error)) throw error;
        setMessage("El enlace ya venció o fue utilizado. Solicite uno nuevo desde Iniciar sesión.");
        setView("login"); setAuthReturnPending(false); setLoading(false);
        return;
      }
      const { data, error } = await supabase.auth.getSession();
      if (cancelled || controller.signal.aborted) return;
      // A late restore must not replace a newer explicit login or sign-out.
      if (revision !== authRevision.current) return;
      if (data.session) recordLinkActivity();
      if (data.session && (params.has("code") || hashParams.has("access_token"))) {
        const clean = new URL(window.location.href);
        clean.searchParams.delete("code"); clean.searchParams.delete("flow_id"); clean.hash = "";
        history.replaceState({}, "", clean.pathname + clean.search);
      }
      if (error) {
        if (!isInvalidSessionError(error)) throw error;
        setView("login");
        setMessage("Su sesión ya no es válida. Inicie sesión nuevamente.");
      }
      currentUserId.current = data.session?.user.id || null;
      setSession(data.session);
      setLoadError(false);
      if (!data.session || resetting || authType === "recovery") setLoading(false);
      if (!data.session && (params.has("code") || hashParams.has("error") || invited || resetting || authType === "invite" || authType === "recovery")) {
        setMessage("El enlace ya venció o fue utilizado. Solicite uno nuevo.");
        setView("login");
        setInvitationAttempt(false);
        setNeedsPassword(false);
        setLoading(false);
      }
      setAuthReturnPending(false);
      }, 30000);
      } catch (error) {
        if (cancelled || revision !== authRevision.current) return;
        retryLoad.current = completeAuthReturn;
        setMessage(LOAD_RETRY_MESSAGE);
        const timedOut = error && typeof error === 'object' && 'code' in error && error.code === 'SESSION_CHECK_TIMEOUT';
        const transient = !!timedOut || isTransientReadError(error);
        setLoadFailure(transient);
        setLoadError(!transient);
        if (!transient) setAuthReturnPending(false);
        setLoading(false);
      } finally {
        if (restoring === controller) restoring = null;
      }
    };
    void completeAuthReturn();
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_OUT") {
        clearLoginOpening();
        authRevision.current++;
        accountRequest.current += 1;
        currentUserId.current = null;
        invitationValidation.current = false;
        setLoadFailure(false);
        setLoadError(false);
        setLoading(false);
        setAuthReturnPending(false);
        setInvitationAttempt(false);
        sessionActivityStorage().removeItem(ACTIVITY_KEY);
        setSession(null);
        setBillingOpen(false);
        setPurchaseDestination(null);
        setAccount(null);
        setGoogleRegistration(false);
        setNeedsPassword(false);
        setView("login");
        history.replaceState({}, "", `${window.location.pathname}?login=1`);
        window.scrollTo({ top: 0 });
      }
      if (event === "PASSWORD_RECOVERY") {
        authRevision.current++;
        setAuthReturnPending(false); setLoading(false);
        currentUserId.current = s?.user.id || null;
        setSession(s);
        setPasswordReason("reset");
        setNeedsPassword(true);
      }
      if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        authRevision.current++;
        if (s) recordLinkActivity();
        setAuthReturnPending(false);
        if (s && currentUserId.current !== s.user.id) setLoading(true);
        if (s && currentUserId.current !== s.user.id) {
          if (currentUserId.current) { setBillingOpen(false); setPurchaseDestination(null); }
          currentUserId.current = s.user.id;
          accountRequest.current++;
          setAccount(null);
          setLoadFailure(false);
          setLoadError(false);
        }
        setSession((current) => current && s && current.user.id === s.user.id &&
          sessionTokenId(current.access_token) === sessionTokenId(s.access_token) ? current : s);
      }
    });
    return () => { cancelled = true; restoring?.abort(); accountRequest.current++; activeAccountRead.current?.controller.abort(); data.subscription.unsubscribe(); };
  }, []);
  useEffect(() => {
    if (!invitationAttempt || !session || invitationValidation.current) return;
    invitationValidation.current = true;
    const validateInvitation = async () => {
      setLoading(true);
      setLoadFailure(false);
      try {
        if (!invitationToken) throw new Error("El enlace ya venció o fue utilizado. Solicite uno nuevo.");
        const current = await supabase.auth.getSession();
        if (current.error) {
          if (isInvalidSessionError(current.error)) throw new Error("El enlace ya venció o fue utilizado. Solicite uno nuevo.");
          throw new AccountAccessError("retry", LOAD_RETRY_MESSAGE);
        }
        if (!current.data.session) throw new Error("El enlace ya venció o fue utilizado. Solicite uno nuevo.");
        const response = await fetch("/api/invitation", {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${current.data.session.access_token}` },
          body: JSON.stringify({ invitation: invitationToken }),
        });
        const result = await response.json().catch(() => ({}));
        if (currentUserId.current !== session.user.id) return;
        if (response.status >= 500 || response.status === 429 || response.status === 408) throw new AccountAccessError("retry", LOAD_RETRY_MESSAGE);
        if (!response.ok) throw new Error(result.error || "El enlace ya venció o fue utilizado. Solicite uno nuevo.");
        setInvitationAccess(result.access||null);
        setPasswordReason("invite");
        setNeedsPassword(true);
        setAuthReturnPending(false);
        setLoading(false);
      } catch (error) {
        if (currentUserId.current !== session.user.id) return;
        if ((error instanceof AccountAccessError && error.kind === "retry") || error instanceof TypeError || (error instanceof Error && error.name === "AbortError")) {
          retryLoad.current = validateInvitation;
          setMessage(LOAD_RETRY_MESSAGE);
          setLoadFailure(true);
          setLoading(false);
          return;
        }
        await signOutCurrentSession();
        setSession(null);
        setAccount(null);
        setNeedsPassword(false);
        setInvitationAttempt(false);
        setAuthReturnPending(false);
        setView("login");
        setMessage(error instanceof Error ? userMessage(error) : "El enlace ya venció o fue utilizado. Solicite uno nuevo.");
        history.replaceState({}, "", `${window.location.pathname}?login=1`);
        setLoading(false);
      }
    };
    void validateInvitation();
  }, [invitationAttempt, invitationToken, session]);
  useEffect(() => {
    if (!session) return;
    let timer: ReturnType<typeof setTimeout>;
    let closing = false;
    const logout = async () => {
      if (closing) return;
      closing = true;
      clearTimeout(timer);
      await signOutCurrentSession();
      setView("login");
      setNeedsPassword(false);
      history.replaceState({}, "", `${window.location.pathname}?login=1`);
      window.scrollTo({ top: 0 });
    };
    const resetTimer = () => {
      if (closing) return;
      if (remainingIdleTime(sessionActivityStorage().getItem(ACTIVITY_KEY)) === 0) {
        void logout();
        return;
      }
      sessionActivityStorage().setItem(ACTIVITY_KEY, String(Date.now()));
      window.dispatchEvent(new Event(ACTIVITY_EVENT));
      clearTimeout(timer);
      timer = setTimeout(verify, Math.min(isAppMode() ? APP_IDLE_LIMIT : INACTIVITY_LIMIT_MS, 86400000));
    };
    const verify = () => {
      if (closing) return;
      const remaining = remainingIdleTime(sessionActivityStorage().getItem(ACTIVITY_KEY));
      if (remaining === 0) void logout();
      else { clearTimeout(timer); timer = setTimeout(verify, Math.min(remaining, 86400000)); }
    };
    const events = ["pointerdown", "keydown", "scroll", "touchstart"];
    events.forEach((event) =>
      window.addEventListener(event, resetTimer, { passive: true }),
    );
    if (sessionActivityStorage().getItem(ACTIVITY_KEY)) verify(); else resetTimer();
    window.addEventListener("focus", verify);
    document.addEventListener("visibilitychange", verify);
    return () => {
      closing = true;
      clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, resetTimer));
      window.removeEventListener("focus", verify);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [session]);
  useEffect(() => {
    // Do not decide between the public landing and the private dashboard until
    // Supabase has finished restoring the persisted session. Otherwise the
    // landing can flash briefly before an authenticated account is loaded.
    if (authReturnPending) return;
    if (!session) {
      setAccount(null);
      setSupportAccount(false);
      setLoading(false);
      return;
    }
    if (needsPassword || invitationAttempt) return;
    loadAccount();
  }, [session, authReturnPending, needsPassword, invitationAttempt]);
  async function loadAccount() {
    if (navigator.onLine === false) {
      retryLoad.current = loadAccount;
      // Keep an established screen intact, and wait for online before reading.
      if (!loadError) setLoadFailure(true);
      setLoading(!account);
      return;
    }
    if (activeAccountRead.current?.request === accountRequest.current && !activeAccountRead.current.controller.signal.aborted) return;
    activeAccountRead.current?.controller.abort();
    const request = ++accountRequest.current;
    const controller = new AbortController();
    activeAccountRead.current = {request, controller};
    const currentRequest = () => request === accountRequest.current && !controller.signal.aborted;
    setLoading(!account);
    setMessage("");
    try {
      await runSessionVerification(controller, async signal => {
      const support = await supabase.rpc("v2_is_support_agent").abortSignal(signal);
      if (support.error) throw new AccountAccessError(isTransientReadError({...support.error,status:support.status}) ? 'retry' : 'failed', LOAD_RETRY_MESSAGE);
      if (!currentRequest()) return;
      if (typeof support.data !== 'boolean') throw new AccountAccessError('failed', LOAD_RETRY_MESSAGE);
      setSupportAccount(support.data === true);
      if (support.data === true) { setAccount(null); setLoadFailure(false); setLoadError(false); return; }
      if (!account && session && enabledSocialProvider(session.user) && hasOAuthMethod(session.access_token)) {
        const profile = await googleProfileRequest(undefined, signal);
        if (!currentRequest()) return;
        if (profile.state === 'needs_profile') { setGoogleRegistration(true); setLoadFailure(false); setLoadError(false); return; }
        if (profile.state === 'blocked' || profile.state === 'closed') throw new AccountAccessError('revoked',
          profile.state === 'closed' ? 'El registro público está temporalmente deshabilitado.' : 'Esta cuenta no tiene acceso activo a UnoMesa. Complete su invitación o consulte al administrador.');
        if (profile.state !== 'ready') throw new AccountAccessError('failed', LOAD_RETRY_MESSAGE);
        clearGoogleRegistrationIntent();
        setGoogleRegistration(false);
      }
      let verifiedAccount: Account | undefined;
      let lastError: unknown;
      // Confirmation links can restore Auth a moment before every dependent
      // service is ready. Retry briefly instead of flashing the landing page or
      // forcing the user to submit the login form twice.
      for (const delay of [0, 300, 700, 1400]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (!currentRequest()) return;
        if (navigator.onLine === false) throw new AccountAccessError('retry', LOAD_RETRY_MESSAGE);
        try { verifiedAccount = await readVerifiedAccount(supabase, session?.user.id || "", undefined, signal); break; }
        catch (error) {
          if (error instanceof AccountAccessError && error.kind !== 'retry') throw error;
          lastError = error;
        }
      }
      if (!verifiedAccount) throw lastError;
      if (!currentRequest()) return;
      rememberBranch(session!.user.id,verifiedAccount.restaurantId);
      setAccount(verifiedAccount);
      setLoadFailure(false);
      setLoadError(false);
      }, 30000);
    } catch (error) {
      if (request !== accountRequest.current) return;
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
      if ((error instanceof AccountAccessError && (error.kind === 'invalid_session' || error.kind === 'revoked')) || isInvalidSessionError(error) || code === 'GOOGLE_SESSION' || code === 'GOOGLE_ACCESS') {
        await signOutCurrentSession();
        setSession(null);
        setAccount(null);
        setGoogleRegistration(false);
        setNeedsPassword(false);
        setView("login");
        setMessage(code === 'GOOGLE_SESSION' ? 'Su sesión ya no es válida. Inicie sesión nuevamente.' : code === 'GOOGLE_ACCESS' ? 'Esta cuenta no tiene acceso activo a UnoMesa. Consulte al administrador.' : userMessage(error));
        history.replaceState({}, "", `${window.location.pathname}?login=1`);
      } else {
        retryLoad.current = loadAccount;
        setMessage(LOAD_RETRY_MESSAGE);
        const failed = ['GOOGLE_DISABLED','GOOGLE_RESPONSE_INVALID','GOOGLE_SECURITY'].includes(code)
          || !(code === 'SESSION_CHECK_TIMEOUT' || isTransientReadError(error));
        setLoadError(failed);
        setLoadFailure(!failed);
      }
    } finally {
      if (activeAccountRead.current?.request === request) activeAccountRead.current = null;
      if (request === accountRequest.current) setLoading(false);
    }
  }
  async function switchBranch(id:string){
    if(!session||id===account?.restaurantId)return;
    activeAccountRead.current?.controller.abort();
    const request=++accountRequest.current;
    const next=await readVerifiedAccount(supabase,session.user.id,id);
    if(request!==accountRequest.current)return;
    rememberBranch(session.user.id,next.restaurantId);
    setAccount(next);setBillingOpen(false);setPurchaseDestination(null);setLoadFailure(false);setLoadError(false);
  }
  async function retryFailedLoad() {
    if (retrying.current || navigator.onLine === false || document.visibilityState !== 'visible') return;
    retrying.current = true;
    try { await retryLoad.current(); }
    finally { retrying.current = false; }
  }
  useEffect(() => {
    if (!loadFailure) return;
    let cancelled = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const canRetry = () => navigator.onLine !== false && document.visibilityState === 'visible';
    // Schedule after completion, not on an interval: slow requests are never
    // superseded every few seconds, and failed refreshes keep the screen paused.
    const retry = async () => {
      clearTimeout(timer);
      if (running || cancelled || !canRetry()) return;
      running = true;
      try { await retryFailedLoad(); }
      finally { running = false; }
      if (!cancelled && canRetry()) timer = setTimeout(retry, 3000);
    };
    timer = setTimeout(retry, 3000);
    window.addEventListener("online", retry);
    window.addEventListener("focus", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      cancelled = true; clearTimeout(timer);
      window.removeEventListener("online", retry);
      window.removeEventListener("focus", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [loadFailure]);
  useEffect(() => {
    if (!session || !account) return;
    let lastRefresh = 0;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      // A known unpaid trial deadline closes cached business screens even if the
      // verification request is interrupted. Only a fresh server result reopens it.
      if (account.billingEnforcementEnabled && !account.trialExempt && !account.paidUntil && Date.parse(account.trialEndsAt) <= Date.now())
        setAccount(current => current && !current.trialExempt && !current.paidUntil && Date.parse(current.trialEndsAt) <= Date.now() ? { ...current, canWrite: false } : current);
      if (Date.now() - lastRefresh > 15000) { lastRefresh = Date.now(); void loadAccount(); }
    };
    const paymentRefresh = () => { void loadAccount(); };
    const applicationRefresh = () => { activeAccountRead.current?.controller.abort(); void loadAccount(); };
    window.addEventListener('unomesa:application-access-changed', applicationRefresh);
    const purchased = (event: Event) => {
      const result = (event as CustomEvent).detail;
      if (!account.isOwner || currentUserId.current !== session.user.id || result?.ownerId !== session.user.id ||
          result.restaurantId !== (account.billingRootId || account.restaurantId) ||
          !['apple', 'google_play'].includes(result.provider) || !['test', 'live'].includes(result.mode)) return;
      setPurchaseDestination({owner: session.user.id, restaurant: account.restaurantId});
      setBillingOpen(false);
      const url = new URL(window.location.href);
      if (url.searchParams.has('billing')) {
        url.searchParams.delete('billing');
        history.replaceState(history.state, '', url);
      }
      // A status read started before checkout can still contain the old plan.
      activeAccountRead.current?.controller.abort();
      void loadAccount();
    };
    window.addEventListener('unomesa:subscription-purchased', purchased);
    window.addEventListener("mrmaa:billing-updated", paymentRefresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    // A verified paid period supersedes the original trial. Ask the server again at
    // the first relevant boundary, including when it grants a new grace period.
    const now = Date.now();
    const deadlines = [account.paidUntil || account.trialEndsAt, account.graceEndsAt]
      .map(value => Date.parse(value || "")).filter(value => value > now);
    const delay = Math.min(2147480000, Math.max(1000, Math.min(...deadlines) - now + 1000));
    const timer = !account.trialExempt && account.canWrite && deadlines.length ? setTimeout(() => { lastRefresh = 0; refresh(); }, delay) : undefined;
    return () => { window.removeEventListener('unomesa:application-access-changed', applicationRefresh); window.removeEventListener('unomesa:subscription-purchased', purchased); window.removeEventListener("mrmaa:billing-updated", paymentRefresh); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); if (timer) clearTimeout(timer); };
  }, [session?.user.id, account]);
  function startTrial(plan: PlanCode, interval: BillingInterval = "month") {
    setSelectedPlan("advanced");
    setSelectedInterval("month");
    setView(PUBLIC_SIGNUP_ENABLED ? "signup" : "login");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  if (loading || authReturnPending || (loadFailure && !account))
    return (
      <AccessLoading text="Validando acceso. Un momento…"/>
    );
  const loadErrorNotice = <main className="center"><section className="moduleCard loadRetryPanel" role="alert">
    <h1>No se pudo completar la carga</h1>
    <p>{userMessage(message)}</p>
    <button type="button" className="primary" onClick={() => void retryFailedLoad()}>Reintentar</button>
  </section></main>;
  if (loadError && !account) return loadErrorNotice;
  if (session && needsPassword) {
    return (
      <SetInvitedPassword
        reason={passwordReason}
        invitationToken={invitationToken}
        invitationAccess={invitationAccess}
        done={() => {
          history.replaceState({}, "", window.location.pathname);
          setNeedsPassword(false);
          setInvitationAttempt(false);
          setInvitationToken("");
          loadAccount();
        }}
      />
    );
  }
  if (session && googleRegistration) return <GoogleRegistration user={session.user} done={() => {
    setGoogleRegistration(false); void loadAccount();
  }} />;
  if (session && supportAccount) return <><SignedInOpening key={session.user.id} user={session.user.id}/><SupportWorkspace session={session}/></>;
  if (session && account) {
    const branches=<BranchSwitcher restaurantId={account.restaurantId} name={account.restaurantName} onSwitch={switchBranch} onChanged={loadAccount} onBilling={()=>{if(confirmDiscardChanges())setBillingOpen(true)}}/>;
    if(account.branchDeletedAt) return <>{branches}<main className="center"><section className="moduleCard"><h1>Sucursal en la papelera</h1><p>Esta sucursal ya no está disponible para trabajar. El propietario puede recuperarla durante 30 días desde Sus sucursales → Papelera.</p></section></main></>;
    const checkingSandbox = (!!account.sandboxAccessUntil && !sandboxLease) || appleAccess.verifyInsteadOfCheckout;
    if (checkingSandbox || (!account.canWrite && (account.branchEnabled!==false || account.canReadBranch===false))) return loadError ? loadErrorNotice : <>
      {!appleAccess.opening && <SignedInOpening key={session.user.id} user={session.user.id}/>}
      <RestrictedAccount key={`${session.user.id}:${sessionTokenId(session.access_token) || ''}:${account.restaurantId}`} account={account} opening={appleAccess.opening} appleOwner={appleAccess.appleOwner} appleUnavailable={appleAccess.unavailable} checkingSandbox={checkingSandbox && !appleAccess.purchaseConflict} confirmingApplePlan={confirmingApplePlan} syncingApple={appleAccess.syncing} branches={branches} />
    </>;
    if (billingOpen) return <><SignedInOpening key={session.user.id} user={session.user.id}/><main className="billingPage"><button type="button" className="secondary" onClick={() => { setBillingOpen(false); history.replaceState({}, "", window.location.pathname); void loadAccount(); }} translate="no">{language === "en" ? "← Back to UnoMesa" : "← Volver a UnoMesa"}</button><BillingPanel restaurantId={account.restaurantId} /></main></>;
    const cancellationEndsAt = account.sandboxAccessUntil
      ? (sandboxLease?.cancelAtPeriodEnd ? new Date(sandboxLease.periodEnd).toISOString() : null)
      : (account.cancelAtPeriodEnd ? account.paidUntil : null);
    return (
      <>
      {account.branchEnabled===false&&<BranchReadOnlyNotice/>}
      {!account.trialExempt && cancellationEndsAt && <ExpiryBanner endsAt={cancellationEndsAt} canManage={account.isOwner} onManage={() => {if(confirmDiscardChanges())setBillingOpen(true)}} />}
      {!account.trialExempt && !appleAccess.holdTrialNotice && account.canWrite && !account.paidUntil && account.subscriptionStatus === "trialing" && <TrialBanner endsAt={account.trialEndsAt} canManage={account.isOwner} onManage={() => {if(confirmDiscardChanges())setBillingOpen(true)}} />}
      {(loadFailure || loadError) && <SessionConnectionDialog preserveScreen={loadFailure && !loadError}>{loadError ? loadErrorNotice : null}</SessionConnectionDialog>}
      <Dashboard
        branchSelector={branches}
        onReservationsAfterPurchase={purchaseDestination?.owner === session.user.id && purchaseDestination.restaurant === account.restaurantId ? arrivedAfterPurchase : undefined}
        key={`${session.user.id}:${account.restaurantId}`}
        readOnly={!account.canWrite}
        session={session}
        trialEndsAt={account.trialEndsAt}
        planCode={account.planCode}
        initialRestaurantId={account.restaurantId}
        initialRestaurantName={account.restaurantName}
      />
      </>
    );
  }
  if (session) return <AccessLoading text="Preparando UnoMesa…"/>;
  if (view !== "landing" || isAppMode())
    return (
      <AccessForm
        mode={view === "landing" ? "login" : view}
        selectedPlan={selectedPlan}
        selectedInterval={selectedInterval}
        message={message}
        signedIn={(next) => {
          authRevision.current++; currentUserId.current = next.user.id;
          setAuthReturnPending(false); setLoading(true); setLoadFailure(false);
          setSession(current => current === next ? { ...next } : next);
        }}
        back={() => setView(isAppMode() ? "login" : "landing")}
      />
    );
  return <PublicLanguage language={publicLanguage}><Landing startTrial={startTrial} login={() => setView("login")} /></PublicLanguage>;
}

// Share the measured height with the dashboard and full-screen map as the notice wraps.
function reserveExpiryBannerSpace(banner: HTMLDivElement | null) {
  if (!banner || !isAppMode()) return;
  const style = document.documentElement.style;
  const measure = () => style.setProperty("--app-notice-height", `${banner.offsetHeight}px`);
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(banner);
  return () => {
    observer.disconnect();
    style.removeProperty("--app-notice-height");
  };
}

function ExpiryBanner({ endsAt, canManage, onManage }: { endsAt: string; canManage: boolean; onManage: () => void }) {
  const { language } = useAppPreferences(), en = language === "en";
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(timer); }, []);
  const remaining = Date.parse(endsAt) - now;
  if (!Number.isFinite(remaining) || remaining <= 0 || remaining > 7 * 86400000) return null;
  const days = Math.ceil(remaining / 86400000);
  const date = new Intl.DateTimeFormat(en ? "en-US" : "es-GT", { dateStyle: "medium", timeStyle: "short" }).format(new Date(endsAt));
  return <div ref={reserveExpiryBannerSpace} className={`trialBanner ${days <= 3 ? "urgent" : ""}`} role="status" translate="no"><span><strong>{en ? `Subscription ends in ${days} day(s) · ${date}` : `Su suscripción vence en ${days} día(s) · ${date}`}</strong><small>{en ? "Renewal is canceled. Reactivate it to keep access to your restaurant modules." : "La renovación está cancelada. Reactívela para conservar el acceso a los módulos del restaurante."}{!canManage && (en ? " Contact your administrator." : " Contacte al administrador principal.")}</small></span>{canManage && <button type="button" onClick={onManage}>{en ? "Manage subscription" : "Gestionar suscripción"}</button>}</div>;
}

function TrialBanner({ endsAt, canManage, onManage }: { endsAt: string; canManage: boolean; onManage: () => void }) {
  const { language } = useAppPreferences(), en = language === "en";
  const days = useTrialDays(endsAt);
  if (!days) return null;
  const remaining = trialDaysText(days, en);
  if(isAppMode())return <div className={`appTrialBanner ${days<=2?'urgent':''}`} role="status" translate="no"><span><b>{remaining}</b></span>{canManage?<button type="button" onClick={onManage}>{en?'Choose plan':'Elegir plan'}</button>:<small>{en?'Ask your administrator':'Consulte al administrador'}</small>}</div>;
  return <div className={`trialBanner ${days <= 2 ? "urgent" : ""}`} translate="no"><span><strong>{remaining}</strong><small>{canManage ? (en ? "Choose a plan to keep access when your trial ends." : "Elija un plan para mantener el acceso al terminar su prueba.") : (en ? "Ask your restaurant owner to activate a plan before the trial ends." : "Pida al administrador principal activar un plan antes del vencimiento.")}</small></span>{canManage && <button type="button" onClick={onManage}>{en ? (days <= 2 ? "Activate a plan" : "Choose a plan") : (days <= 2 ? "Activar plan" : "Elegir plan")}</button>}</div>;
}

function BranchReadOnlyNotice(){const {language}=useAppPreferences();return <p className="moduleNotice" role="status">{language==="en"?"This location is read-only. Switch locations or manage the package; your records are retained.":"Sucursal en modo de consulta. Puede cambiar de sucursal o gestionar el paquete; sus datos se conservan."}</p>}

function RestrictedAccount({ account, branches, opening, appleOwner, appleUnavailable, checkingSandbox, confirmingApplePlan, syncingApple }: { account: Account; branches: React.ReactNode; opening: boolean; appleOwner: boolean; appleUnavailable: boolean; checkingSandbox: boolean; confirmingApplePlan: boolean; syncingApple: boolean }) {
  const { language } = useAppPreferences(), en = language === "en";
  // A failed passive read is neither a purchase nor proof of a network problem.
  // Open the regular, provider-checked picker without a disclosure step. Never
  // unmount a purchase in progress while StoreKit is returning its result.
  const canPresent = !checkingSandbox || (appleOwner && appleUnavailable && !confirmingApplePlan && !account.sandboxAccessUntil);
  const [presented, setPresented] = useState(canPresent);
  useEffect(() => { if (canPresent) setPresented(true); }, [canPresent]);
  const showBilling = canPresent || presented;
  if (opening && !showBilling) return <AccessLoading text={en ? 'Opening UnoMesa…' : 'Abriendo UnoMesa…'}/>;
  const appleEntry = !appleOwner ? undefined : !checkingSandbox ? 'plans' : canPresent ? 'unverified' : 'pending';
  const trialExpired = !account.paidUntil && !account.trialExempt && !account.canWrite;
  const exportExpired = account.exportUntil && new Date(account.exportUntil).getTime() < Date.now();
  return <>{branches}
    <main className="expired restrictedAccount" data-apple-plans={appleOwner || undefined}>
      <section className="restrictedAccountShell">
        <header className="restrictedAccountHeader">
          <BrandLogo />
          {!appleOwner && <span className="heroTag" translate="no">{en ? "Account access" : "Acceso a su cuenta"}</span>}
          {checkingSandbox ? <>
            <h1 translate="no">{confirmingApplePlan ? (en ? "Confirming access to your plan" : "Confirmando el acceso a tu plan") : (en ? "Your subscription" : "Tu suscripción")}</h1>
            {(!showBilling || confirmingApplePlan) && <>
              <p role="status" translate="no">{confirmingApplePlan
                ? (en ? "Apple confirmed your plan. You don't need to pay again." : "Apple confirmó tu plan. No necesitas volver a pagar.")
                : (en ? "We're checking your subscription with Apple." : "Estamos consultando tu suscripción con Apple.")}</p>
              <button type="button" className="secondary" disabled={syncingApple} aria-busy={syncingApple}
                onClick={() => window.dispatchEvent(new Event('unomesa:apple-verification-retry'))} translate="no">
                {syncingApple ? (en ? "Verifying with Apple…" : "Verificando con Apple…") : (en ? "Check my subscription" : "Consultar mi suscripción")}
              </button>
            </>}
          </> : <>
            <h1 translate="no">{trialExpired ? (en ? "Your free trial has ended" : "Su prueba gratuita terminó") : (en ? "Your account is restricted" : "Su cuenta tiene acceso restringido")}</h1>
            {!appleOwner && <p translate="no">{en ? "Activate a plan to regain access. Your restaurant opens once your payment is confirmed." : "Active un plan para recuperar el acceso. Su restaurante se abre cuando se confirma el pago."}</p>}
          </>}
          {!account.isOwner && <p translate="no">{en ? "Contact your restaurant’s main administrator to activate a plan." : "Contacte al administrador principal de su restaurante para activar un plan."}</p>}
          {!checkingSandbox && account.deletionScheduledAt && <p role="alert" translate="no">{en ? "If you do not reactivate your subscription, this restaurant’s data will be deleted on " : "Si no reactiva la suscripción, los datos de este restaurante se eliminarán el "}{new Intl.DateTimeFormat(en ? "en-US" : "es-GT", { dateStyle: "long" }).format(new Date(account.deletionScheduledAt))}.</p>}
        </header>
        <IOSAccessGuide en={en} />
        {account.isOwner && showBilling && <BillingPanel restaurantId={account.restaurantId} appleEntry={appleEntry} />}
        {appleOwner && !showBilling && <section className="applePlanPreview" translate="no">
          <h2>{en ? "UnoMesa plans" : "Planes de UnoMesa"}</h2>
          <p>{en ? "Monthly or annual for one location. Advanced also offers monthly packages for 2–4 locations." : "Mensual o anual para una sucursal. Advanced también ofrece paquetes mensuales de 2 a 4 sucursales."}</p>
          {PLANS.map(plan => <article key={plan.code}>
            <h3>{plan.name}</h3><span>{(en ? plan.en : plan.es)[plan.code === 'basic' ? 0 : plan.code === 'intermediate' ? 1 : 2]}</span>
          </article>)}
        </section>}
        {!checkingSandbox && !trialExpired && (!exportExpired ? <SecurityCenter restaurantId={account.restaurantId} exportOnly /> : <p>El periodo disponible para descargar información terminó. Contacte a soporte.</p>)}
        <details translate="no"><summary>{en?"Delete account":"Eliminar cuenta"}</summary><AccountDeletionLink language={language}/></details>
        <button className="link" onClick={() => signOutCurrentSession()}>Cerrar sesión</button>
      </section>
    </main>
  </>;
}

function SetInvitedPassword({
  done,
  reason,
  invitationToken,
  invitationAccess,
}: {
  done: () => void;
  reason: "invite" | "reset";
  invitationToken: string;
  invitationAccess:InvitationAccess|null;
}) {
  const { language } = useAppPreferences();
  const [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [accepted, setAccepted] = useState(false),
    [message, setMessage] = useState(""),[saving,setSaving]=useState(false),[activated,setActivated]=useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordIsStrong(password))
      return setMessage("Use 8 caracteres o más, con mayúscula, minúscula, número y carácter especial.");
    if (password !== confirm)
      return setMessage("Las contraseñas no coinciden.");
    if (!accepted)
      return setMessage("Debe aceptar los Términos y la Política de privacidad.");
    if(saving)return;
    setSaving(true);setMessage("");
    try {
    if (reason === "invite" && !activated) {
      const current = await supabase.auth.getSession();
      const accessToken = current.data.session?.access_token;
      if (!accessToken || !invitationToken)
        return setMessage("El enlace ya venció o fue utilizado. Solicite uno nuevo.");
      const response = await fetch("/api/invitation", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ invitation: invitationToken, password }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok)
        return setMessage(result.error || "No fue posible activar el acceso. Solicite una invitación nueva.");
      setActivated(true);
      if(result.restaurant_id&&current.data.session)rememberBranch(current.data.session.user.id,result.restaurant_id);
    } else if(reason === "reset") {
      const { error } = await supabase.auth.updateUser({ password, data: { unomesa_password_set: true } });
      if (error) return setMessage(error.message);
    }
    if (reason === "reset") {
      await signOutCurrentSession();
      window.location.assign(accountEntryPath());
      return;
    }
    const consent = await supabase.rpc("v2_accept_legal", {
      version: LEGAL_VERSION,
      browser: navigator.userAgent.slice(0, 500),
    });
    if (consent.error) return setMessage(userMessage(consent.error));
    done();
    }catch(error){setMessage(userMessage(error));}finally{setSaving(false)}
  }
  return (
    <main className="auth">
      <section className="authBrand">
        <BrandLogo inverse />
        <h1>
          {reason === "reset" ? "Recupere su acceso." : "Active su acceso."}
        </h1>
        <p>
          {reason === "reset"
            ? "Cree una nueva contraseña para UnoMesa."
            : "Cree la contraseña con la que ingresará a UnoMesa."}
        </p>
      </section>
      <section className="authCard">
        {reason === "invite" && invitationAccess && <div className="invitationAccessSummary" translate="no">
          <small>{language==='en'?'You are invited to':'Le invitan a'}</small><h2>{invitationAccess.company}</h2>
          <p>{language==='en'?'Your assigned locations and roles':'Sus sucursales y permisos'}</p>
          <ul>{invitationAccess.branches.map(branch=><li key={branch.id}><strong>{branch.name}</strong><span>{roleLabel(branch.role,language==='en')}</span></li>)}</ul>
          <p>{language==='en'?'You will only see information from these locations. You can switch between them from the restaurant menu.':'Solo verá información de estas sucursales. Podrá cambiar entre ellas desde el menú del restaurante.'}</p>
        </div>}
        <h2>Crear contraseña</h2>
        <form className="form" onSubmit={save}>
          <label>
            Contraseña
            <PasswordInput
              required
              autoComplete="new-password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <PasswordRequirements value={password} />
          <label>
            Confirmar contraseña
            <PasswordInput
              required
              autoComplete="new-password"
              minLength={8}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>
          <label className="legalConsent">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
            />
            <span>
              <span translate="no">{language === "en" ? "I accept the " : "Acepto los "}<a href={legalHref("terms", language)} target="_blank" rel="noreferrer">{language === "en" ? "Terms and Conditions" : "Términos y condiciones"}</a>{language === "en" ? " and " : " y la "}<a href={legalHref("privacy", language)} target="_blank" rel="noreferrer">{language === "en" ? "Privacy Policy" : "Política de privacidad"}</a>.</span>
            </span>
          </label>
          {message && <p className="error">{userMessage(message)}</p>}
          <button className="primary" disabled={saving}>{saving?"Activando acceso…":"Guardar y entrar"}</button>
        </form>
      </section>
    </main>
  );
}

function Landing({ startTrial, login, analyticsEnabled = true }: { startTrial: (p: PlanCode, interval?: BillingInterval) => void; login: () => void; analyticsEnabled?: boolean }) {
  useEffect(() => { if (analyticsEnabled) return startLandingPixel(); }, [analyticsEnabled]);
  useEffect(() => { if (analyticsEnabled) return startLandingGoogleAds(); }, [analyticsEnabled]);
  const [preview, setPreview] = useState(1);
  const [demoOpen, setDemoOpen] = useState(false);
  const [interval, setInterval] = useState<BillingInterval>("month");
  const { language, currency, setPreferences } = useAppPreferences();
  const en = language === "en";
  const copy = (es: string, english: string) => en ? english : es;
  const features = [
    [ShieldCheck, copy("Ayuda cuando la necesita", "Help when you need it"), copy("Tutorial paso a paso sin límite y asistente de IA en español e inglés para explicar cómo usar UnoMesa. 50 consultas al mes compartidas por restaurante.", "Unlimited step-by-step tutorial and an AI assistant in Spanish and English to explain how to use UnoMesa. 50 questions per month shared by each restaurant."), copy("Todos los planes", "All plans")],
    [CalendarDays, copy("Reservaciones en orden", "Reservations in order"), copy("Busque por cliente, fecha y área. Registre invitados, anticipos y métodos de pago, y revise avisos de coincidencia de área y horario.", "Search by customer, date and area. Track guests, deposits and payment methods, and review area and time overlap alerts."), "Basic +"],
    [FileText, copy("De cotización a reserva", "From quote to reservation"), copy("Busque productos y áreas mientras escribe. Agregue o quite líneas, calcule descuentos y propina, personalice el diseño y descargue el PDF en A4.", "Search products and areas as you type. Add or remove lines, calculate discounts and tips, customize your layout and download an A4 PDF."), "Basic +"],
    [Clock3, copy("Seguimiento a tiempo", "Timely follow-up"), copy("Avisos de próximos eventos y pendientes como confirmar el menú. Edite o quite recordatorios desde Cotizaciones; los de eventos pasados dejan de mostrarse automáticamente.", "Upcoming event reminders and pending items such as confirming the menu. Edit or dismiss reminders from Quotes; past-event reminders stop appearing automatically."), "Basic +"],
    [Users, copy("Clientes conectados", "Connected customer records"), copy("Importe clientes desde Excel con una plantilla y revisión de duplicados. Busque, edite y vincule sus datos con cotizaciones y reservaciones.", "Import customers from Excel with a template and duplicate review. Search, edit and link their details to quotes and reservations."), "Basic +"],
    [Clock3, copy("Horarios claros para el equipo", "Clear team schedules"), copy("Empleados y turnos por área, asignación por fechas, descansos, permisos y comidas. Colores claros a elección, copia de horarios y descarga PDF e impresión A4 por rango.", "Employees and shifts by area, date-based assignments, days off, leave and meal breaks. Choose light colors, copy schedules, download PDFs and print a date range on A4."), "Intermediate +"],
    [BarChart3, copy("Resultados para decidir", "Results to guide decisions"), copy("Reportes de conversión, valor de cotizaciones aprobadas, anticipos, saldos, clientes frecuentes y horas programadas. Filtre, compare y exporte.", "Reports on conversion, approved quote value, deposits, balances, frequent customers and scheduled hours. Filter, compare and export."), "Advanced"],
    [UserPlus, copy("Cada persona, su acceso", "The right access for each person"), copy("Hasta 1, 5 o 15 usuarios según el plan. Asigne roles y controle las descargas de Excel del equipo. Cada usuario puede activar la verificación en dos pasos.", "Up to 1, 5 or 15 users depending on your plan. Assign roles and control team Excel downloads. Each user can enable two-step verification."), copy("Según plan", "By plan")],
    [LayoutGrid, copy("Su restaurante en un mapa", "Your restaurant on one map"), copy("Organice mesas, salones y niveles. Reserve desde el plano o el formulario, consulte la agenda por mesa y comparta el servicio en PDF.", "Arrange tables, rooms and floors. Book from the map or form, view each table’s schedule and share the service as a PDF."), copy("Todos los planes", "All plans")],
    [ShieldCheck, copy("Datos privados por restaurante", "Private data for each restaurant"), copy("Acceso según permisos y datos separados por negocio. Sus datos personales y operativos no se venden ni se utilizan para publicidad de terceros.", "Permission-based access and data separated by business. Your personal and operational data is not sold or used for third-party advertising."), copy("Todos los planes", "All plans")],
    [FileText, copy("Documentos a su medida", "Documents your way"), copy("Personalice logo, campos y plantillas. Descargue o imprima cotizaciones, reservas, planos y horarios con las opciones de cada módulo.", "Customize your logo, fields and templates. Download or print quotes, reservations, floor plans and schedules using each module’s options."), copy("Según módulo y plan", "By module and plan")],
    [LayoutGrid, copy("Su trabajo, en cada dispositivo", "Your work, across devices"), copy("Web, iOS y Android con la misma cuenta. En la app, navegue por tarjetas, paneles y un menú deslizable; en el plano, acerque y recorra con los dedos.", "Web, iOS and Android with the same account. In the app, use cards, panels and a swipe-open menu; pinch and pan the floor plan with your fingers."), copy("Todos los planes", "All plans")],
  ] as const;
  const faqs = [
    [copy("¿Qué es un software de reservaciones para restaurantes?", "What is restaurant reservation software?"),copy("Es una herramienta para centralizar fechas, horarios, invitados y mesas. UnoMesa conecta esa agenda interna con cotizaciones de eventos, clientes y la organización del equipo.", "It is a tool for organizing dates, times, guests and tables. UnoMesa connects that internal agenda to event quotes, customer records and team coordination.")],
    [copy("¿Sirve para eventos y grupos grandes?", "Can I manage events and large groups?"),copy("Sí. Prepare cotizaciones para celebraciones, graduaciones o reuniones de empresa y conviértalas en reservas. Asigne mesas individuales o un área completa desde el formulario o el plano.", "Yes. Prepare quotes for celebrations, graduations or corporate gatherings and convert them into reservations. Assign individual tables or an entire area from the form or floor plan.")],
    [copy("¿Puedo recibir solicitudes desde un enlace público?", "Can I receive requests through a public link?"),copy("Sí. Configure y publique la página de su restaurante con menús, salones y un formulario para solicitar eventos. Las solicitudes llegan al buzón de UnoMesa para que su equipo prepare la cotización. Enviar una solicitud no confirma una reserva ni cobra un anticipo; su equipo revisa la disponibilidad y registra los pagos recibidos.", "Yes. Set up and publish your restaurant page with menus, spaces and an event request form. Requests arrive in your UnoMesa inbox so your team can prepare a quote. Submitting a request does not confirm a booking or collect a deposit; your team checks availability and records payments received.")],
    [copy("¿Puedo administrar varias sucursales?", "Can I manage multiple locations?"),copy("Sí. Advanced multisucursal reúne sus locales bajo la cuenta principal, con datos y permisos separados. Puede copiar selectivamente ajustes, menús, planos y clientes. En la web, una sucursal cuesta US$55 al mes; desde dos, US$45 por sucursal al mes: dos suman US$90.", "Yes. Advanced for multiple locations brings your restaurants under one principal account, with separate data and permissions. Selectively copy settings, menus, floor plans and customers. On the website, one location costs US$55 per month; from two onward, US$45 per location per month: two total US$90.")],
    [copy("¿Qué incluye la prueba?", "What does the trial include?"), copy("Las cuentas nuevas reciben 10 días de Advanced sin tarjeta. Puede explorar primero y elegir un plan desde su cuenta. Al terminar la prueba necesita una suscripción para continuar operando.", "New accounts get 10 days of Advanced without a card. Explore first and choose a plan from your account. You need a subscription to keep working after the trial ends.")],
    [copy("¿Qué cambia entre los planes?", "How do plans differ?"), copy("Basic incluye clientes, reservaciones, cotizaciones y plano de mesas para 1 usuario. Intermediate añade empleados y horarios para hasta 5 usuarios. Advanced añade reportes completos y amplía el equipo a 15.", "Basic includes customers, reservations, quotes and the floor plan for 1 user. Intermediate adds employees and schedules for up to 5 users. Advanced adds full reports and expands the team to 15.")],
    [copy("¿Puedo usarlo en mi teléfono?", "Can I use it on my phone?"), copy("Sí. Descargue UnoMesa para Android desde Google Play o úselo en el navegador de su teléfono, tableta o computadora. La app y la web comparten la misma cuenta y los datos de su restaurante.", "Yes. Download UnoMesa for Android from Google Play or use it in your phone, tablet or computer browser. The app and website share the same account and restaurant data.")],
    [copy("¿Cómo aprendo a usarlo?", "How do I learn to use it?"), copy("El tutorial dentro de UnoMesa tiene un índice por temas, instrucciones paso a paso y consejos para evitar errores. Puede volver a abrirlo cuando lo necesite.", "The tutorial inside UnoMesa includes a topic index, step-by-step instructions and tips to avoid mistakes. Reopen it whenever you need.")],
    [copy("¿El aviso contacta al cliente automáticamente?", "Does a reminder contact the customer automatically?"), copy("No. El aviso aparece dentro de Cotizaciones para que su equipo haga el seguimiento. Quitar el aviso no elimina la cotización.", "No. It appears inside Quotes so your team can follow up. Dismissing the reminder does not delete the quote.")],
    [copy("¿Cómo recibo ayuda?", "How do I get help?"), copy("Use el tutorial y el instructivo dentro de la aplicación o escriba al correo de soporte. La atención se realiza por email.", "Use the in-app tutorial and guide, or contact support by email.")],
  ];
  return <main className="landing landingRefined" lang={language} translate="no">
    {publicSiteOrigin()&&<script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(publicStructuredData(language)).replace(/</g,"\\u003c")}}/>}
    {analyticsEnabled && <LandingAnalytics demoActive={demoOpen} />}
    {demoOpen && <PublicDemo onClose={() => setDemoOpen(false)} signupEnabled={PUBLIC_SIGNUP_ENABLED}
      onStartTrial={() => { setDemoOpen(false); startTrial("advanced"); }} />}
    <nav className="landingNav"><a className="landingLogo" href="#top"><BrandLogo /></a>
      <div><a href="#funciones">{copy("Funciones", "Features")}</a><a href="#pagina-publica">{copy("Página pública", "Public page")}</a><a href="#sucursales">{copy("Sucursales", "Locations")}</a><a href="#planes">{copy("Planes", "Plans")}</a>
      <div className="landingLanguages" aria-label={copy("Idioma", "Language")}><a href="/es" hrefLang="es" lang="es" aria-current={!en?"page":undefined} onClick={()=>setPreferences("es",currency)}>ES</a><a href="/" hrefLang="en" lang="en" aria-current={en?"page":undefined} onClick={()=>setPreferences("en",currency)}>EN</a></div>
      <div className="landingAuthActions">
        <a className="secondary landingAccountLink" href="/?login=1" onClick={e => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); login(); } }}>{copy("Iniciar sesión", "Sign in")}</a>
        {PUBLIC_SIGNUP_ENABLED && <a className="primary landingAccountLink" href="/?signup=1" onClick={e => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); startTrial("advanced", interval); } }}>{copy("Pruebe gratis", "Try it free")}</a>}
      </div></div></nav>
    <GooglePlayDownload language={language}/>
    <section className="hero" id="top"><div><span className="heroTag">{copy("Para restaurantes que reciben grupos y eventos", "For restaurants that host groups and events")}</span>
      <h1>{copy("Software de reservaciones", "Restaurant reservation software")}<br/><em>{copy("para restaurantes.", "Built for every event.")}</em></h1>
      <p>{copy("Organice las reservas del día y los eventos de grupos grandes en un solo lugar. Prepare cotizaciones de menús, dé seguimiento a cada propuesta y asigne mesas o salones, con anticipos y datos del cliente a mano.", "Manage everyday reservations and large group events in one place. Prepare menu quotes, follow up on each proposal and assign tables or rooms, with deposits and customer details close at hand.")}</p>
      <div className="heroActions"><button className="primary" onClick={() => PUBLIC_SIGNUP_ENABLED ? startTrial("advanced") : login()}>{copy(PUBLIC_SIGNUP_ENABLED ? "Pruebe gratis 10 días" : "Iniciar sesión", PUBLIC_SIGNUP_ENABLED ? "Try free for 10 days" : "Sign in")}<ArrowRight/></button><button type="button" className="landingDemoButton" aria-haspopup="dialog" onClick={() => setDemoOpen(true)}><Play size={17} aria-hidden="true"/>{copy("Ver demo sin registro", "Try demo without signup")}</button></div><p className="trialReassurance">{copy("10 días de Advanced · Sin tarjeta", "10 days of Advanced · No card required")}</p><a className="landingPriceAnchor" href="#planes">{copy(`Después, planes desde US$${plans[0].monthly}/mes por restaurante`,`Then, plans from US$${plans[0].monthly}/month per restaurant`)}<ArrowRight size={15}/></a></div>
      <div className="heroPanel landingPreview"><div className="miniTop"><BrandLogo className="brandLogoMini" /><span>{copy("Vista de ejemplo", "Example preview")}</span></div>
        <div className="previewTabs" role="group" aria-label={copy("Explorar funciones", "Explore features")}>
          {[copy("Cotizaciones", "Quotes"), copy("Reservaciones", "Reservations"), copy("Horarios", "Schedules")].map((label, i) => <button type="button" aria-pressed={preview === i} className={preview === i ? "selected" : ""} onClick={() => setPreview(i)} key={i}>{label}</button>)}
        </div>
        <div className="previewContent" aria-live="polite">
          <span className="previewEyebrow">{copy("Su próximo evento, en orden", "Your next event, organized")}</span>
          <h2>{[copy("Cena de aniversario", "Anniversary dinner"), copy("Una reserva lista para recibir", "Ready to welcome your guests"), copy("Un equipo bien organizado", "A well-organized team")][preview]}</h2>
          <p>{preview === 2 ? copy("Salón · Horarios del personal", "Dining room · Staff schedules") : copy("Terraza · 24 invitados", "Terrace · 24 guests")}</p>
          {preview === 0 ? <><div className="previewNotice"><Clock3 size={18}/><span>{copy("Contactar · Faltan 5 días", "Follow up · In 5 days")}</span></div><div className="previewLine"><span>{copy("Menú de celebración", "Celebration menu")}</span><strong>24 × $35</strong></div><div className="previewLine"><span>{copy("Subtotal de ejemplo", "Example subtotal")}</span><strong>$840</strong></div></> : preview === 1 ? <><div className="previewNotice confirmed"><Check size={18}/>{copy("Confirmada", "Confirmed")}</div><div className="previewLine"><span>{copy("Hora de llegada", "Arrival time")}</span><strong>19:00</strong></div><div className="previewLine"><span>{copy("Anticipo registrado", "Deposit recorded")}</span><strong>$336</strong></div></> : <div className="previewSchedule">{[["Ana", "16:00–22:00"], ["Luis", "16:00–22:00"], ["Sofía", copy("Descanso", "Day off")]].map(([name, shift], i) => <div key={name}><strong>{name}</strong><span className={i === 2 ? "dayOff" : ""}>{shift}</span></div>)}</div>}
          <div className="previewCaption"><ShieldCheck size={17}/>{[copy("Productos, seguimiento y PDF en un solo lugar.", "Products, follow-up and PDFs in one place."), copy("Cliente, área y anticipo conectados al evento.", "Customer, area and deposit linked to the event."), copy("Colores claros. Descarga PDF e impresión A4.", "Light colors. PDF downloads and A4 printing.")][preview]}</div>
          <button type="button" className="landingDemoPreview" aria-haspopup="dialog" onClick={() => setDemoOpen(true)}>{copy("Probar una cotización y una reserva", "Try a quote and a reservation")}<ArrowRight size={16} aria-hidden="true"/></button>
        </div>
      </div></section>
    <div className="landingBenefits">{[copy("10 días de prueba sin tarjeta", "10-day trial, no card required"), copy("Español e inglés", "Spanish and English"), copy("Tutorial y asistente IA", "Tutorial and AI assistant")].map(text => <span key={text}><Check size={18}/>{text}</span>)}</div>
    <section className="landingWorkflow" aria-labelledby="workflow-heading"><div><span className="heroTag">{copy("Un flujo para todo su equipo", "One workflow for your team")}</span><h2 id="workflow-heading">{copy("Del primer contacto al evento.", "From first contact to a great event.")}</h2></div><ol>{[[copy("Prepare la propuesta", "Prepare the proposal"),copy("Cotice menús, invitados y servicios. Comparta un PDF con la imagen de su restaurante.", "Quote menus, guests and services. Share a PDF with your restaurant’s branding.")],[copy("Confirme la reservación", "Confirm the reservation"),copy("Convierta la cotización y conserve los datos del cliente, el evento y los anticipos registrados.", "Convert the quote and retain the customer, event and recorded deposit details.")],[copy("Organice el servicio", "Organize the service"),copy("Asigne mesas o un área completa. Consulte la agenda y coordine a su equipo.", "Assign tables or an entire area. Check the agenda and coordinate your team.")]].map(([title,body],i)=><li key={title}><span>0{i+1}</span><h3>{title}</h3><p>{body}</p></li>)}</ol></section>
    <section className="landingEventLink" aria-labelledby="group-events-heading">
      <div><span className="heroTag">{copy("Eventos y grupos grandes", "Events and large groups")}</span><h2 id="group-events-heading">{copy("Una cena de empresa necesita más que una mesa.", "A company dinner needs more than a table.")}</h2><p>{copy("Menú por persona, salón, horario, propuesta pendiente y anticipo: mantenga juntos los detalles de cada celebración. Explore cómo conectar la solicitud, la cotización y la reserva en UnoMesa.", "Menu per guest, room, time, pending proposal and deposit: keep the details of every celebration together. Explore how to connect the request, quote and reservation in UnoMesa.")}</p></div>
      <a href={en?"/restaurant-event-management":"/es/software-eventos-restaurantes"}>{copy("Ver gestión de eventos", "Explore event management")}<ArrowRight size={18} aria-hidden="true"/></a>
    </section>
    <LandingFloorPlan en={en} signupEnabled={PUBLIC_SIGNUP_ENABLED} onStart={()=>PUBLIC_SIGNUP_ENABLED?startTrial("advanced"):login()}/>
    <section className="landingTeamSchedules" aria-labelledby="team-schedules-heading">
      <div className="landingTeamCopy">
        <span className="heroTag">{copy("Horarios del personal", "Staff schedules")}</span>
        <h2 id="team-schedules-heading">{copy("Organice los horarios de su equipo.", "Organize your team's schedules.")}</h2>
        <p>{copy("Asigne turnos, descansos y permisos. Consulte el calendario mensual por área y comparta los horarios en PDF o Excel.", "Assign shifts, days off and leave. View the monthly calendar by area and share schedules as PDF or Excel.")}</p>
        <ul>{[copy("Turnos y comidas en un solo calendario", "Shifts and meal breaks in one calendar"), copy("Copie horarios para preparar las próximas fechas", "Copy schedules to prepare upcoming dates"), copy("Colores para identificar cada asignación", "Colors to identify each assignment")].map(text => <li key={text}><Check aria-hidden="true"/>{text}</li>)}</ul>
        <p className="landingTeamAvailability">{copy("Disponible en Intermediate y Advanced. Incluido en la prueba gratuita de Advanced.", "Available in Intermediate and Advanced. Included in the free Advanced trial.")}</p>
        <button type="button" className="primary" onClick={() => PUBLIC_SIGNUP_ENABLED ? startTrial("advanced") : login()}>{copy(PUBLIC_SIGNUP_ENABLED ? "Probar horarios gratis" : "Iniciar sesión", PUBLIC_SIGNUP_ENABLED ? "Try schedules free" : "Sign in")}<ArrowRight aria-hidden="true"/></button>
      </div>
      <figure className="landingTeamExample">
        <figcaption><strong>{copy("Su equipo, de un vistazo", "Your team at a glance")}</strong><span>{copy("Ejemplo ilustrativo · Datos ficticios", "Illustrative example · Sample data")}</span></figcaption>
        <div className="landingTeamTableWrap">
          <table><caption>{copy("Salón · Ejemplo de tres días", "Dining room · Three-day example")}</caption>
            <thead><tr><th scope="col">{copy("Empleado", "Employee")}</th>{[copy("Lun", "Mon"), copy("Mar", "Tue"), copy("Mié", "Wed")].map(day => <th scope="col" key={day}>{day}</th>)}</tr></thead>
            <tbody>
              <tr><th scope="row">Ana</th><td><span className="teamShift">11:00–19:00</span></td><td><span className="teamShift">11:00–19:00</span></td><td><span className="teamRest">{copy("Descanso", "Day off")}</span></td></tr>
              <tr><th scope="row">Luis</th><td><span className="teamShift">14:00–22:00</span></td><td><span className="teamRest">{copy("Descanso", "Day off")}</span></td><td><span className="teamShift">14:00–22:00</span></td></tr>
              <tr><th scope="row">Sofía</th><td><span className="teamLeave">{copy("Permiso", "Leave")}</span></td><td><span className="teamShift">11:00–19:00</span></td><td><span className="teamShift">11:00–19:00</span></td></tr>
            </tbody>
          </table>
        </div>
        <p>{copy("Vista mensual · Organización por área · PDF y Excel", "Monthly view · Organized by area · PDF and Excel")}</p>
      </figure>
    </section>
    <LandingConnected en={en}/>
    <section className="featuresSection" id="funciones"><div className="sectionIntro"><span>{copy("Herramientas que trabajan juntas", "Tools that work together")}</span><h2>{copy("Menos tareas sueltas. Más claridad.", "Fewer scattered tasks. More clarity.")}</h2></div>
      <div className="featureGrid">{[...features.slice(1, 3), features[4], features[5], features[3], features[0], ...features.slice(6)].map(([Icon,title,body,plan]) => <article key={title}><Icon/><small className="landingPlanLabel">{plan}</small><h3>{title}</h3><p>{body}</p></article>)}</div></section>
    <section className="plansSection" id="planes"><div className="sectionIntro"><span>{copy("Planes simples", "Simple plans")}</span><h2>{copy("Precios claros desde el principio.", "Clear pricing from the start.")}</h2><p>{copy("Empiece con 10 días de Advanced gratis. Después elija su plan. Precios en USD; el pago anual cubre 12 meses por el precio de 10 mensualidades.", "Start with 10 free days of Advanced, then choose your plan. Prices in USD; annual billing covers 12 months for the price of 10 monthly payments.")}</p></div>
      <PlanCards interval={interval} onInterval={setInterval} onChoose={() => PUBLIC_SIGNUP_ENABLED && startTrial("advanced")} trialAdvanced signup busy={!PUBLIC_SIGNUP_ENABLED}/></section>
    <section className="featuresSection landingFaq"><div className="sectionIntro"><span>{copy("Antes de comenzar", "Before you start")}</span><h2>{copy("Respuestas claras.", "Clear answers.")}</h2></div>{faqs.map(([q,a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</section>
    <section className="landingFinal"><span className="heroTag">{copy("Administración para restaurantes", "Restaurant management")}</span><h2>{copy("Pruebe UnoMesa con su próxima reserva.", "Try UnoMesa with your next reservation.")}</h2><p>{copy("Cree su cuenta, registre una reserva y explore las herramientas de Advanced durante 10 días. Sin tarjeta y con ayuda dentro de la aplicación.", "Create your account, add a reservation and explore Advanced tools for 10 days. No card required, with help inside the app.")}</p><button className="primary" onClick={() => PUBLIC_SIGNUP_ENABLED ? startTrial("advanced") : login()}>{copy(PUBLIC_SIGNUP_ENABLED ? "Comenzar mi prueba" : "Iniciar sesión", PUBLIC_SIGNUP_ENABLED ? "Start my free trial" : "Sign in")}<ArrowRight/></button><GooglePlayDownload language={language} compact/></section>
    <footer className="landingFooter"><div className="landingLogo"><BrandLogo /></div><p>UnoMesa LLC · {copy("Administración para restaurantes", "Restaurant management")}</p><a href="mailto:support@unomesa.com">support@unomesa.com</a><div className="legalLinks"><a href={legalHref("terms", language)}>{copy("Términos", "Terms")}</a><a href={legalHref("privacy", language)}>{copy("Privacidad", "Privacy")}</a><a href={legalHref("subscriptions", language)}>{copy("Suscripciones y reembolsos", "Subscriptions and refunds")}</a><a href={legalHref("dataProcessing", language)}>{copy("Tratamiento de datos", "Data processing")}</a><a href={legalHref("accountDeletion", language)}>{copy("Eliminar cuenta", "Delete account")}</a></div></footer>
  </main>;
}

function AccessCountryFlag({ country, countryName }: FlagProps) {
  return <span role="img" aria-label={countryName}>{String.fromCodePoint(...Array.from(country).map(letter => 127397 + letter.charCodeAt(0)))}</span>;
}

function AccessForm({
  mode,
  selectedPlan,
  selectedInterval,
  message,
  signedIn,
  back,
}: {
  mode: "login" | "signup";
  selectedPlan: PlanCode;
  selectedInterval: BillingInterval;
  message: string;
  signedIn: (session: Session) => void;
  back: () => void;
}) {
  const { language, languageReady, country, countryReady, setPreferences, t } = useAppPreferences();
  const [app] = useState(()=>isAppMode()), [signupStep,setSignupStep] = useState(0), [loginStep,setLoginStep] = useState(0);
  const en=language==="en";
  const countryEdited = useRef(false), currencyEdited = useRef(false);
  const countryLabels = language === "en" ? phoneLabelsEn : phoneLabelsEs;
  const submitting = useRef(false);
  const accessHeading = useRef<HTMLHeadingElement>(null);
  const [form, setForm] = useState({
      name: "",
      restaurant: "",
      phone: "",
      country: registrationCountry(country),
      language,
      currency: publicLocale(country).currency,
      email: "",
      password: "",
      confirmPassword: "",
    }),
    [accepted, setAccepted] = useState(false),
    [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState(message),
    [feedbackKind, setFeedbackKind] = useState<"error" | "success" | "info">("error"),
    [currentMode, setCurrentMode] = useState(mode),
    [signupPlan] = useState<PlanCode>("advanced"),
    [signupInterval] = useState<BillingInterval>("month"),
    [showRecovery, setShowRecovery] = useState(false),
    [captchaToken, setCaptchaToken] = useState(""),
    [captchaAttempt, setCaptchaAttempt] = useState(0);
  const [confirmation,setConfirmation]=useState<{email:string;wait:number}|null>(null);
  const [retryUntil,setRetryUntil]=useState(0),[retrySeconds,setRetrySeconds]=useState(0);
  useEffect(()=>{if(!retryUntil){setRetrySeconds(0);return;}const tick=()=>setRetrySeconds(Math.max(0,Math.ceil((retryUntil-Date.now())/1000)));tick();const timer=setInterval(tick,1000);return()=>clearInterval(timer)},[retryUntil]);
  const appSignup=app&&currentMode==="signup",showAccountFields=!appSignup||signupStep===0;
  const appLogin=app&&currentMode==='login'&&!showRecovery;
  const accessSiteKey=TURNSTILE_SITE_KEY;
  useEffect(() => {
    setForm(current => current.language === language ? current : { ...current, language });
  }, [language]);
  useEffect(() => {
    if (!countryReady || countryEdited.current) return;
    setForm(current => ({ ...current, country: registrationCountry(country),
      currency: currencyEdited.current ? current.currency : publicLocale(country).currency }));
  }, [country, countryReady]);
  useEffect(() => {
    if (feedbackKind === "success" && currentMode === "login" && !showRecovery) {
      accessHeading.current?.focus();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [feedbackKind, currentMode, showRecovery]);
  const registrationOpen = useRef(false);
  const invalidReported = useRef(false);
  useEffect(() => {
    if (currentMode !== "signup" || showRecovery) { registrationOpen.current = false; return; }
    const stop = startRegistrationAnalytics();
    const stopMeta = startRegistrationPixel();
    const stopGoogle = startRegistrationGoogleAds();
    if (!registrationOpen.current) {
      registrationOpen.current = true;
      trackRegistration("Registro_abierto");
    }
    return () => { stop(); stopMeta(); stopGoogle(); };
  }, [currentMode, showRecovery]);
  const plan = plans.find((x) => x.code === signupPlan)!;
  const field = (k: string, v: string) => setForm((o) => ({ ...o, [k]: v }));
  const renewCaptcha = () => {
    setCaptchaToken("");
    setCaptchaAttempt((attempt) => attempt + 1);
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current || (currentMode === "signup" && retrySeconds > 0)) return;
    setFeedback("");
    setFeedbackKind("error");
    if(appLogin&&loginStep===0){setLoginStep(1);requestAnimationFrame(()=>accessHeading.current?.focus({preventScroll:true}));return;}
    if (currentMode === "signup") trackRegistration("Registro_intento");
    const reject = (message: string, reason: string) => {
      if (currentMode === "signup") trackRegistration("Registro_error", reason);
      return setFeedback(message);
    };
    if (!configured)
      return reject("Faltan las variables de Supabase en Vercel.", "configuration");
    if (currentMode === "signup" && !PUBLIC_SIGNUP_ENABLED)
      return reject("El registro público está temporalmente deshabilitado. Ingrese con una cuenta existente o mediante una invitación.", "closed");
    if (currentMode === "signup" && form.password !== form.confirmPassword)
      return reject("Las contraseñas no coinciden.", "password_mismatch");
    if (currentMode === "signup" && !passwordIsStrong(form.password))
      return reject("Use 8 caracteres o más, con mayúscula, minúscula, número y carácter especial.", "password_policy");
    if (currentMode === "signup" && !accepted) return reject("Debe aceptar los Términos y la Política de privacidad.", "terms");
    if(appSignup&&signupStep===0){setSignupStep(1);requestAnimationFrame(()=>accessHeading.current?.focus({preventScroll:true}));window.scrollTo({top:0});return;}
    if (accessSiteKey && !captchaToken)
      return reject(app?"Estamos verificando el acceso. Espere un momento e intente nuevamente.":"Complete la verificación de seguridad.", "captcha");
    submitting.current = true;
    setBusy(true);
    try {
    if (currentMode === "login") {
      // Reiniciar antes de que SIGNED_IN monte el control de inactividad.
      sessionActivityStorage().setItem(ACTIVITY_KEY, String(Date.now()));
      const r = await supabase.auth.signInWithPassword({
        email: form.email.trim(),
        password: form.password,
        options: { captchaToken: captchaToken || undefined },
      });
      if (r.error?.code === "email_not_confirmed") {
        setConfirmation({email:form.email.trim().toLowerCase(),wait:0});
        setForm(current=>({...current,password:"",confirmPassword:""}));
      } else if (r.error)
        setFeedback(
          accessError(r.error.message),
        );
      else if (r.data.session) {markLoginOpening(r.data.session.user.id);signedIn(r.data.session);}
    } else {
      const response = await fetch("/api/register", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.email.trim(), password: form.password, captchaToken: captchaToken || undefined,
          full_name: form.name.trim(), restaurant_name: form.restaurant.trim(), phone: form.phone.trim(), country: countryLabels[form.country as Country] || form.country,
          language: emailLanguage(form.language), currency: form.currency, plan_code: signupPlan, billing_cycle: signupInterval, accepted }),
      });
      const result = await response.json();
      if (!response.ok || result.ok !== true) {
        trackRegistration("Registro_error", result.code === "REGISTRATION_IN_PROGRESS" ? "pending" : response.status === 429 ? "rate_limit" : "server");
        if (result.code === "REGISTRATION_IN_PROGRESS") setFeedbackKind("info");
        if (result.retryAfter) setRetryUntil(Date.now()+Math.min(300,Number(result.retryAfter))*1000);
        setFeedback(result.error || "No se pudo crear la cuenta. Intente nuevamente.");
      } else {
        trackRegistration("Registro_exitoso");
        if (result.requiresEmailConfirmation !== false) setConfirmation({email:form.email.trim().toLowerCase(),wait:result.retryAfter||60});
        setRetryUntil(0);
        setCurrentMode("login");
        setLoginStep(1);
        setShowRecovery(false);
        setAccepted(false);
        setForm((current) => ({ ...current, email: current.email.trim(), password: "", confirmPassword: "" }));
        setFeedbackKind("success");
        setFeedback(result.requiresEmailConfirmation === false || result.session
          ? "Registro exitoso. Ya puede iniciar sesión con su correo y contraseña."
          : "Registro exitoso. Confirme su cuenta con el enlace enviado a su correo electrónico antes de iniciar sesión. Revise también la carpeta de correo no deseado.");
        try { history.replaceState({}, "", `${window.location.pathname}?login=1`); } catch {}
      }
    }
    } catch {
      if (currentMode === "signup") trackRegistration("Registro_error", "network");
      setFeedbackKind("error");
      setFeedback("No se pudo conectar. Intente nuevamente.");
    } finally {
      // Cloudflare tokens are single-use, even when the password was incorrect.
      renewCaptcha();
      submitting.current = false;
      setBusy(false);
    }
  }
  async function resetPassword() {
    if (submitting.current) return;
    setFeedback("");
    setFeedbackKind("error");
    if (!form.email.trim())
      return setFeedback(
        "Escriba su correo electrónico para recuperar la contraseña.",
      );
    if (accessSiteKey && !captchaToken)
      return setFeedback(app?"Estamos verificando el acceso. Espere un momento e intente nuevamente.":"Complete la verificación de seguridad.");
    submitting.current = true;
    setBusy(true);
    const recoveryUrl = new URL(siteOrigin());
    recoveryUrl.searchParams.set("reset", "1");
    try {
    const { error } = await supabase.auth.resetPasswordForEmail(
      form.email.trim(),
      { redirectTo: recoveryUrl.toString(), captchaToken: captchaToken || undefined },
    );
    setFeedbackKind(error ? "error" : "success");
    setFeedback(
      error
        ? accessError(error.message)
        : "Le enviamos un enlace para crear una nueva contraseña. Revise también la carpeta de correo no deseado.",
    );
    } catch {
      setFeedbackKind("error");
      setFeedback("No se pudo conectar. Intente nuevamente.");
    } finally {
      renewCaptcha();
      submitting.current = false;
      setBusy(false);
    }
  }
  const feedbackNotice = feedback && (
    <p className={feedbackKind === "info" ? "accessNotice" : feedbackKind}
      role={feedbackKind === "error" ? "alert" : "status"} translate="no">
      {t(userMessage(feedback))}
    </p>
  );
  if (app && !languageReady) return <AccessLoading text="UnoMesa"/>;
  if (confirmation) return <RegistrationConfirmation email={confirmation.email} app={app} initialWait={confirmation.wait} onLogin={()=>{setConfirmation(null);setCurrentMode("login");setLoginStep(1);setShowRecovery(false);setFeedback("");setRetryUntil(0);renewCaptcha();}} onRegister={()=>{setConfirmation(null);setCurrentMode("signup");setSignupStep(0);setShowRecovery(false);setFeedback("");setRetryUntil(0);renewCaptcha();}}/>;
  return (
    <main className={`accessPage ${app?"appAccessPage appAccessFocused":""} ${currentMode === "signup" && !showRecovery ? "signupPage" : ""}`}>
      <section className="accessAside" hidden={app}>
        <button className="backLink" onClick={back} disabled={busy}>
          ← Volver a UnoMesa
        </button>
        <div>
          <BrandLogo inverse />
          <h1 translate="no">
            {t(showRecovery
              ? "Recupere su acceso."
              : currentMode === "signup"
              ? "Comience su prueba."
              : "Bienvenido de nuevo.")}
          </h1>
          <p translate="no">
            {t(showRecovery
              ? "Le enviaremos un enlace seguro para crear una contraseña nueva."
              : currentMode === "signup"
              ? `Plan ${plan.name}: 10 días gratis, sin tarjeta.`
              : "Ingrese para continuar administrando su restaurante.")}
          </p>
        </div>
      </section>
      <section className="accessContent">
        <form
          className="accessCard"
          onInvalidCapture={(event) => {
            const details = (event.target as HTMLElement).closest("details");
            if (details) details.open = true;
            if (currentMode !== "signup" || showRecovery || invalidReported.current) return;
            invalidReported.current = true;
            trackRegistration("Registro_intento");
            trackRegistration("Registro_error", "browser_validation");
            // Native validation reports every invalid field in the same turn.
            setTimeout(() => { invalidReported.current = false; }, 0);
          }}
          onSubmit={(event) => {
            if (!showRecovery) return submit(event);
            event.preventDefault();
            void resetPassword();
          }}
        >
          {app&&<div className="appAccessBrand" translate="no"><img src={mobileLoginIcons["/mobile-app-icon.png"]} decoding="sync" width="56" height="56" alt=""/><span>UnoMesa<small>{en?'Your restaurant, connected':'Su restaurante, conectado'}</small></span></div>}
          {appLogin&&loginStep===1&&<button type="button" className="appAccessBack" disabled={busy} onClick={()=>{setLoginStep(0);setFeedback('');setForm(current=>({...current,password:''}));renewCaptcha()}}>{en?'← Back':'← Atrás'}</button>}
          {appSignup&&signupStep===1&&!showRecovery&&<button type="button" className="appAccessBack" disabled={busy} onClick={()=>{setSignupStep(0);setFeedback('')}}>{en?'← Account details':'← Datos de acceso'}</button>}
          {appSignup&&!showRecovery&&<p className="appAccessStep" translate="no">{en?'STEP':'PASO'} {signupStep+1} / 2<span aria-hidden="true"><i/><i className={signupStep===1?'isActive':''}/></span></p>}
          <h2 ref={accessHeading} tabIndex={-1} translate="no">
            {t(showRecovery
              ? "Restablecer contraseña"
              : currentMode === "signup"
                ? (appSignup&&signupStep===1?(en?"Your restaurant":"Su restaurante"):"Crear cuenta")
                : appLogin?(loginStep===0?(en?'Sign in to UnoMesa':'Ingresa a UnoMesa'):(en?'Enter your password':'Escribe tu contraseña')):"Iniciar sesión")}
          </h2>
          {app&&!showRecovery&&<p className="appAccessSubtitle" translate="no">{appSignup?(signupStep===0?(en?'Your next event starts here.':'Tu próximo evento empieza aquí.'):(en?'A few details, and you are ready to start.':'Unos datos y todo listo para comenzar.')):(loginStep===0?(en?'Your restaurant. Everything in one place.':'Tu restaurante. Todo en un solo lugar.'):(en?'Continue with the account below.':'Continúa con la cuenta que elegiste.'))}</p>}
          {!app&&!showRecovery && currentMode === "signup" && <p className="signupIntro">Cree su cuenta para comenzar. No se realiza ningún cobro al registrarse.</p>}
          {feedbackKind === "success" && feedbackNotice}
          {!app&&!showRecovery && <GoogleSignIn disabled={busy} registration={currentMode==='signup'} />}
          {app&&!showRecovery&&showAccountFields&&(!appLogin||loginStep===0)&&<><AppleSignIn disabled={busy}/><GoogleSignIn disabled={busy} compact prominent registration={currentMode==='signup'}/></>}
          {showRecovery && (
            <p>
              Escriba el correo electrónico asociado con su cuenta de UnoMesa.
            </p>
          )}
          {!showRecovery && currentMode === "signup" && (!app||signupStep===1) && (
            <>
              <div className="grid2">
                <label>
                  Su nombre
                  <input
                    required
                    autoComplete="name"
                    value={form.name}
                    onChange={(e) => field("name", e.target.value)}
                  />
                </label>
                <label>
                  Restaurante
                  <input
                    required
                    autoComplete="organization"
                    value={form.restaurant}
                    onChange={(e) => field("restaurant", e.target.value)}
                  />
                </label>
                <label>
                  Teléfono
                  <PhoneInput
                    required
                    international
                    flagComponent={app ? AccessCountryFlag : undefined}
                    defaultCountry={form.country || undefined}
                    labels={countryLabels}
                    countryCallingCodeEditable={false}
                    value={form.phone}
                    onChange={(value) => field("phone", value || "")}
                  />
                </label>
              </div>
              <details className="signupOptions" open={countryReady && !form.country ? true : undefined}><summary>Personalizar país, idioma y moneda</summary><div className="grid2">
                <label>
                  País
                  <select
                    required
                    value={form.country}
                    translate="no"
                    onChange={(e) => {
                      countryEdited.current = true;
                      currencyEdited.current = false;
                      const next = publicLocale(e.target.value);
                      setForm(current => ({ ...current, country: registrationCountry(next.country), language: next.language, currency: next.currency }));
                      setPreferences(next.language, next.currency);
                    }}
                  ><option value="">{language === "en" ? "Select your country" : "Seleccione su país"}</option>
                    {[...registrationCountries].sort((a, b) => countryLabels[a].localeCompare(countryLabels[b], language))
                      .map(code => <option key={code} value={code}>{countryLabels[code]}</option>)}
                  </select>
                </label>
                <label>
                  Idioma
                  <select
                    value={form.language}
                    onChange={(e) => {
                      const language = appLanguage(e.target.value);
                      field("language", language);
                      setPreferences(language, form.currency);
                    }}
                  >
                    <option value="es">Español</option>
                    <option value="en">English</option>
                  </select>
                </label>
                <label>
                  Moneda
                  <select
                    value={form.currency}
                    onChange={(e) => {
                      const currency = appCurrency(e.target.value);
                      currencyEdited.current = true;
                      field("currency", currency);
                      setPreferences(form.language, currency);
                    }}
                  >
                    <option value="GTQ">Quetzal (GTQ)</option>
                    <option value="USD">Dólar (USD)</option>
                    <option value="MXN">Peso mexicano (MXN)</option>
                  </select>
                </label>
              </div>
              </details>
              <div className="chosenPlan" hidden={app}><span>Su prueba gratuita</span><strong>Advanced · 10 días · Sin tarjeta</strong><small>Al terminar, elija Basic, Intermediate o Advanced para continuar. No se cobra al registrarse.</small></div>
            </>
          )}
          {showAccountFields&&<><label>
            <span translate="no">{en ? "Email address" : "Correo electrónico"}</span>
            <input
              type="email"
              autoComplete={currentMode==='login'?'username':'email'}
              required
              readOnly={appLogin&&loginStep===1}
              className={appLogin&&loginStep===1?'appAccessChosenEmail':undefined}
              value={form.email}
              onChange={(e) => field("email", e.target.value)}
            />
          </label>
          {!showRecovery && (!appLogin||loginStep===1) && <label>
            <span translate="no">{en ? "Password" : "Contraseña"}</span>
            <PasswordInput
              key={currentMode}
              required
              minLength={currentMode === "signup" ? 8 : undefined}
              autoComplete={currentMode === "signup" ? "new-password" : "current-password"}
              value={form.password}
              onChange={(e) => field("password", e.target.value)}
            />
            {currentMode === "signup" && <small>Mínimo 8 caracteres; incluya mayúscula, minúscula, número y símbolo.</small>}
          </label>}
          {!showRecovery && currentMode === "signup" && <PasswordRequirements value={form.password} />}
          {!showRecovery && currentMode === "signup" && <label>
            Confirmar contraseña
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={form.confirmPassword}
              onChange={(e) => field("confirmPassword", e.target.value)}
              aria-invalid={!!form.confirmPassword && form.password !== form.confirmPassword}
              aria-describedby={form.confirmPassword && form.password !== form.confirmPassword ? "signup-password-mismatch" : undefined}
            />
            {form.confirmPassword && form.password !== form.confirmPassword &&
              <small id="signup-password-mismatch" className="passwordMismatch" role="status">Las contraseñas no coinciden.</small>}
          </label>}
          {!showRecovery && currentMode === "signup" && <label className="legalConsent"><input type="checkbox" required checked={accepted} onChange={event => setAccepted(event.target.checked)} /><span translate="no">{en ? "I accept the " : "Acepto los "}<a href={legalHref("terms", language)} target="_blank" rel="noreferrer">{en ? "Terms" : "Términos"}</a>{en ? " and " : " y la "}<a href={legalHref("privacy", language)} target="_blank" rel="noreferrer">{en ? "Privacy Policy" : "Política de privacidad"}</a>.</span></label>}
          </>}
          {appSignup&&!showRecovery&&<div className="appTrialIntro"><b>{en?'10 days free · No card required':'10 días gratis · Sin tarjeta'}</b><span>{en?'For new accounts. Choose a paid plan when your trial ends.':'Para cuentas nuevas. Al terminar la prueba, elija un plan de pago.'}</span></div>}
          {accessSiteKey&&(!appLogin||loginStep===1)&&(!appSignup||signupStep===1)&&<AccessVerification key={captchaAttempt} quiet={app} siteKey={accessSiteKey} onToken={setCaptchaToken}/>}
          {feedbackKind !== "success" && feedbackNotice}
          <button className="primary fullButton" disabled={busy || (currentMode === "signup" && !showRecovery && (!countryReady || retrySeconds > 0))} translate="no">
            {currentMode === "signup" && retrySeconds > 0 ? (en?`Try again in ${retrySeconds}s`:`Reintentar en ${retrySeconds}s`) : t(busy
              ? "Procesando…"
              : showRecovery
                ? "Enviar enlace de recuperación"
                : currentMode === "signup"
                ? (appSignup&&signupStep===0?"Continuar":"Comenzar prueba gratis")
                : appLogin&&loginStep===0?(en?'Next':'Siguiente'):"Entrar")}
          </button>
          {appLogin&&<button className="appAccessForgot" type="button" disabled={busy} onClick={()=>{setShowRecovery(true);setFeedback('');renewCaptcha()}}>{en?'Forgot password?':'¿Olvidaste tu contraseña?'}</button>}
          {!app&&!showRecovery && currentMode === "login" && (
            <button
              className="link"
              type="button"
              onClick={() => {
                setShowRecovery(true);
                setFeedback("");
                renewCaptcha();
              }}
              disabled={busy}
            >
              ¿Olvidó su contraseña?
            </button>
          )}
          {showRecovery && (
            <button
              className="link"
              type="button"
              onClick={() => {
                setShowRecovery(false);
                setFeedback("");
                renewCaptcha();
              }}
              disabled={busy}
            >
              ← Volver a iniciar sesión
            </button>
          )}
          {!app&&!showRecovery && PUBLIC_SIGNUP_ENABLED && <button
              className="link"
              type="button"
              disabled={busy}
              onClick={() => {
                setCurrentMode(currentMode === "login" ? "signup" : "login");setSignupStep(0);
                setFeedback("");
                renewCaptcha();
              }}
            >
              {currentMode === "login" ? (en?"Don't have an account? Create account":"¿No tiene cuenta? Crear cuenta") : t("¿Ya tiene cuenta? Inicie sesión")}
            </button>}
          {app&&!showRecovery&&PUBLIC_SIGNUP_ENABLED&&<p className="appAccessSwitch" translate="no">{currentMode==='login'?(en?'New to UnoMesa?':'¿Aún no tienes cuenta?'):(en?'Already have an account?':'¿Ya tienes cuenta?')} <button className="link" type="button" disabled={busy} onClick={()=>{setCurrentMode(currentMode==='login'?'signup':'login');setSignupStep(0);setLoginStep(0);setShowRecovery(false);setFeedback('');setForm(current=>({...current,password:'',confirmPassword:''}));renewCaptcha()}}>{currentMode==='login'?(en?'Create account':'Crear cuenta'):(en?'Sign in':'Ingresar')}</button></p>}
          {app && !showRecovery && <IOSAccessGuide en={en} />}
          <p className="authLegal" translate="no">{app?(en?"By continuing, you accept our ":"Al continuar, acepta los "):(language === "en" ? "By signing in, you acknowledge the current " : "Al ingresar, reconoce los ")}<a href={legalHref("terms", language)}>{t("Términos")}</a>{language === "en" ? " and " : " y la "}<a href={legalHref("privacy", language)}>{t("Política de Privacidad")}</a>{language === "en" ? "." : " vigentes."}</p>
          <p className="authLegal" translate="no"><a href={legalHref("accountDeletion", language)}>{en ? "Request account deletion" : "Solicitar eliminación de cuenta"}</a></p>
        </form>
      </section>
    </main>
  );
}

function PasswordRequirements({ value }: { value: string }) {
  const rules = [
    [value.length >= 8, "8 caracteres o más"],
    [/[A-Z]/.test(value), "Una letra mayúscula"],
    [/[a-z]/.test(value), "Una letra minúscula"],
    [/\d/.test(value), "Un número"],
    [/[^A-Za-z0-9]/.test(value), "Un carácter especial"],
  ] as const;
  return <ul className="passwordRules" aria-label="Requisitos de contraseña">
    {rules.map(([ok, label]) => <li className={ok ? "met" : ""} key={label}>{ok ? "✓" : "○"} {label}</li>)}
  </ul>;
}

function accessError(message: string) {
  if (message === "Invalid login credentials") return "Correo o contraseña incorrectos.";
  if (/captcha/i.test(message)) return "La verificación no fue aceptada. Complete la nueva verificación e intente nuevamente.";
  if (/rate.limit|too many requests|request rate/i.test(message)) return "Demasiados intentos. Espere un momento antes de volver a intentar.";
  // Anything not recognized above falls through to the same technical-message
  // filter used everywhere else, instead of handing the raw Auth/Postgres
  // text straight to whoever is looking at the login screen.
  return userMessage(message);
}

function TrialExpired({ account }: { account: Account }) {
  return (
    <main className="expired">
      <section>
        <BrandLogo />
        <span className="heroTag">Prueba finalizada</span>
        <h1>Sus datos siguen seguros.</h1>
        <p>
          La prueba de 10 días del plan{" "}
          {plans.find((x) => x.code === account.planCode)?.name} terminó. Active
          una suscripción para recuperar el acceso.
        </p>
        <button className="primary" disabled>
          Pagos próximamente
        </button>
        <button className="link" onClick={() => signOutCurrentSession()}>
          Cerrar sesión
        </button>
      </section>
    </main>
  );
}

function SupportWorkspace({ session }: { session: Session }) {
  const { language } = useAppPreferences(), en = language === 'en';
  const copy = (es: string, english: string) => en ? english : es;
  const [rows, setRows] = useState<any[]>([]), [selected, setSelected] = useState<any>(null);
  const [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [query, setQuery] = useState('');
  const generation = useRef(0), autoOpened = useRef(false);
  const exit = () => { generation.current++; setSelected(null); history.replaceState({}, '', '/?login=1'); sessionStorage.removeItem('mrmaa-support-link'); };
  async function load(older = false) {
    setBusy(true);
    const result = await supabase.rpc('v2_support_requests', { p_restaurant: null, p_before: older ? rows.at(-1)?.id : null });
    if (result.error) setNotice(copy('No se pudieron cargar las solicitudes.', 'Could not load support requests.'));
    else setRows(previous => older ? [...previous, ...result.data] : result.data);
    setBusy(false);
  }
  async function notifyResolved(id: string) {
    const current = await supabase.auth.getSession();
    const response = await fetch('/api/security/email', {method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${current.data.session?.access_token || ''}`},body:JSON.stringify({action:'support_resolved_notify',id,language})});
    if (!response.ok) throw new Error('EMAIL');
  }
  async function resolveRequest(id: string) {
    if (busy || !confirmDiscardChanges()) return;
    const note = window.prompt(copy('Describa la solución (5–2000 caracteres). Se notificará al administrador y finalizará su acceso.', 'Describe the solution (5–2000 characters). The administrator will be notified and your access will end.'));
    if (note === null) return;
    if (note.trim().length < 5 || note.trim().length > 2000) { window.alert(copy('Escriba entre 5 y 2000 caracteres.', 'Enter 5 to 2000 characters.')); return; }
    setBusy(true);
    try {
      const result = await supabase.rpc('v2_support_resolve',{p_id:id,p_note:note.trim()});
      if(result.error) throw result.error;
      exit();
      try { await notifyResolved(id); setNotice(copy('Solicitud resuelta. Aviso enviado por correo.', 'Request resolved. Email notification sent.')); }
      catch { setNotice(copy('Solicitud resuelta y visible en el historial del restaurante. Falló el correo; puede reintentarlo.', 'Request resolved and visible in the restaurant history. Email failed; you can retry it.')); }
      await load();
    } catch { setNotice(copy('No se pudo resolver. Actualice y compruebe que el permiso siga vigente.', 'Could not resolve. Refresh and check that access is still valid.')); }
    finally {setBusy(false);}
  }
  async function retryResolution(id:string) {
    if(busy)return; setBusy(true);
    try {await notifyResolved(id);setNotice(copy('Aviso enviado.', 'Notification sent.'));await load();}
    catch {setNotice(copy('No se pudo enviar el correo. Reintente.', 'Could not send email. Please retry.'));}
    finally {setBusy(false);}
  }
  async function open(id: string) {
    const request = ++generation.current; setBusy(true); setNotice(''); setSelected(null);
    const result = await supabase.rpc('v2_support_open', { p_id: id });
    if (request !== generation.current) return;
    if (result.error || !result.data) { setNotice(copy('El acceso no está disponible. Puede haber vencido o sido revocado.', 'Access is unavailable. It may have expired or been revoked.')); sessionStorage.removeItem('mrmaa-support-link'); }
    else { setSelected(result.data); history.replaceState({}, '', `/?support=${encodeURIComponent(id)}`); }
    setBusy(false);
  }
  useEffect(() => {
    void load();
    if (!autoOpened.current) { autoOpened.current = true; const id = new URLSearchParams(location.search).get('support') || sessionStorage.getItem('mrmaa-support-link'); if (id && /^[a-f0-9-]{36}$/i.test(id)) void open(id); }
    return () => { generation.current++; };
  }, []);
  useEffect(() => {
    if (!selected) return;
    const request = generation.current;
    async function check() {
      const result = await supabase.rpc('v2_support_open', { p_id: selected.id, p_record: false });
      if (request !== generation.current) return;
      if (result.error || !result.data || Date.parse(selected.expires_at) <= Date.now()) {
        exit(); setNotice(copy('El acceso terminó o no se pudo verificar. Vuelva a abrir una solicitud vigente.', 'Access ended or could not be verified. Open a valid request again.')); void load();
      }
    }
    const timer = setInterval(() => void check(), 15000);
    const expires = setTimeout(() => { if (request === generation.current) { exit(); setNotice(copy('El permiso de soporte venció.', 'Support access expired.')); void load(); } }, Math.max(0, Date.parse(selected.expires_at) - Date.now()));
    const focus = () => void check(); window.addEventListener('focus', focus);
    return () => { clearInterval(timer); clearTimeout(expires); window.removeEventListener('focus', focus); };
  }, [selected?.id]);
  const back = () => { if (!confirmDiscardChanges()) return; exit(); void load(); };
  if (selected) return <div className="supportMode"><div className="supportBanner" role="status" translate="no"><div><strong>{copy('Acceso de soporte', 'Support access')} · {selected.restaurant_name}</strong><span>{selected.permission === 'edit' ? copy('Ver y editar', 'View and edit') : copy('Solo lectura', 'View only')} · {copy('Hasta ', 'Until ')}{new Date(selected.expires_at).toLocaleString(en ? 'en-US' : 'es-GT')}</span></div><button className="primary" disabled={busy} onClick={() => void resolveRequest(selected.id)}>{copy('Marcar como resuelta', 'Mark as resolved')}</button><button className="secondary" onClick={back}>{copy('Volver a solicitudes', 'Back to requests')}</button></div><Dashboard key={`${session.user.id}:${selected.id}`} session={session} initialRestaurantId={selected.restaurant_id} initialRestaurantName={selected.restaurant_name} planCode={selected.plan_code} trialEndsAt={selected.trial_ends_at} /></div>;
  const visible = rows.filter(row => `${row.restaurant_name} ${row.reason}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  return <main className="supportWorkspace" translate="no"><header className="supportListHeading"><div><BrandLogo /><p>support@unomesa.com</p><h1>{copy('Solicitudes de soporte', 'Support requests')}</h1></div><button className="secondary" onClick={() => { sessionStorage.removeItem('mrmaa-support-link'); void signOutCurrentSession(); }}>{copy('Cerrar sesión', 'Sign out')}</button></header><SupportDeletionInbox key={session.user.id} en={en}/><p>{copy('Se muestran solicitudes vigentes y resueltas. Resolver una solicitud finaliza el acceso al restaurante.', 'Active and resolved requests appear here. Resolving a request ends restaurant access.')}</p><div className="supportActions"><input aria-label={copy('Buscar en las solicitudes cargadas', 'Search loaded requests')} placeholder={copy('Buscar en las solicitudes cargadas…', 'Search loaded requests…')} value={query} onChange={e => setQuery(e.target.value)} /><button className="secondary" disabled={busy} onClick={() => void load()}>{copy('Actualizar', 'Refresh')}</button></div>{notice && <p role="alert" className="moduleNotice">{notice}</p>}{busy && <p role="status">{copy('Cargando…', 'Loading…')}</p>}{!busy && !visible.length && <section className="moduleCard">{copy('No hay solicitudes de soporte activas que coincidan.', 'No matching active support requests.')}</section>}<div className="supportRequestList">{visible.map(row => <article className="moduleCard supportRequest" key={row.id}><div className="supportListHeading"><h2>{row.restaurant_name}</h2><span>{row.permission === 'edit' ? copy('Ver y editar', 'View and edit') : copy('Solo lectura', 'View only')}</span></div><p className="supportReason">{row.reason}</p><p>{copy('Vence: ', 'Expires: ')}{new Date(row.expires_at).toLocaleString(en ? 'en-US' : 'es-GT')}</p>{row.resolved_at ? <><strong style={{color:'#166534'}}>{copy('Resuelta','Resolved')}</strong><p className="supportReason">{row.resolution_note}</p>{!row.resolution_notified_at && <button className="secondary" disabled={busy} onClick={() => void retryResolution(row.id)}>{copy('Reintentar correo','Retry email')}</button>}</> : <div className="supportActions"><button className="primary" disabled={busy} onClick={() => void open(row.id)}>{copy('Abrir restaurante', 'Open restaurant')}</button><button className="secondary" disabled={busy} onClick={() => void resolveRequest(row.id)}>{copy('Marcar como resuelta','Mark as resolved')}</button></div>}</article>)}</div>{rows.length > 0 && rows.length % 50 === 0 && <button className="secondary" disabled={busy} onClick={() => void load(true)}>{copy('Cargar más', 'Load more')}</button>}</main>;
}
