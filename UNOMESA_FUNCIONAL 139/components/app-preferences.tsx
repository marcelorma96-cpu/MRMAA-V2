"use client";

import { useRef, createContext, startTransition, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { translate, type AppLanguage } from "@/lib/translations";
import { publicLocale } from "@/lib/public-locale";

export type AppCurrency = "GTQ" | "USD" | "MXN";
type Preferences = {
  language: AppLanguage;
  languageReady: boolean;
  currency: AppCurrency;
  country: string | null;
  countryReady: boolean;
  setPreferences: (language: unknown, currency: unknown) => void;
  t: (value: unknown) => string;
  money: (value: number) => string;
};

const LANGUAGE_KEY = "mrmaa-language";
const CURRENCY_KEY = "mrmaa-currency";
let activeLanguage: AppLanguage = "en";
let activeCurrency: AppCurrency = "GTQ";

export const appLanguage = (value: unknown): AppLanguage => value === "en" ? "en" : "es";
export const appCurrency = (value: unknown): AppCurrency =>
  value === "USD" || value === "MXN" ? value : "GTQ";

export function formatAppMoney(value: number, currency = activeCurrency, language = activeLanguage) {
  const locale = language === "en"
    ? currency === "MXN" ? "en-MX" : currency === "GTQ" ? "en-GT" : "en-US"
    : currency === "MXN" ? "es-MX" : "es-GT";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

export function currentAppLanguage() { return activeLanguage; }
export function currentAppCurrency() { return activeCurrency; }
export function confirmApp(message: string) {
  return window.confirm(translate(message, activeLanguage));
}
export function appLocale(language = activeLanguage) {
  return language === "en" ? "en-US" : "es-GT";
}
export function formatAppDate(value: string | number | Date, options?: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(appLocale(), options).format(new Date(value));
}

export const AppPreferencesContext = createContext<Preferences>({
  language: "en",
  languageReady: false,
  currency: "GTQ",
  country: null,
  countryReady: false,
  setPreferences: () => undefined,
  t: (value) => String(value ?? ""),
  money: (value) => formatAppMoney(value),
});

function translateElement(root: ParentNode, language: AppLanguage) {
  const owner = root instanceof Document ? root : root.ownerDocument;
  if (!owner) return;
  const walker = owner.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    if (parent && !parent.closest("script,style,textarea,code,pre,[contenteditable='true'],[translate='no']")) {
      const original = node.nodeValue || "";
      const trimmed = original.trim();
      if (trimmed) {
        const translated = translate(trimmed, language);
        if (translated !== trimmed)
          node.nodeValue = original.replace(trimmed, translated);
      }
    }
    node = walker.nextNode();
  }
  const elements: Element[] = [];
  if (root instanceof Element) elements.push(root);
  elements.push(...Array.from(root.querySelectorAll("[placeholder],[title],[aria-label]")));
  for (const element of elements) {
    if (element.closest("[translate='no']")) continue;
    for (const attribute of ["placeholder", "title", "aria-label"]) {
      const original = element.getAttribute(attribute);
      if (!original) continue;
      const translated = translate(original, language);
      if (translated !== original) element.setAttribute(attribute, translated);
    }
  }
}

export function AppPreferencesProvider({ children }: { children: React.ReactNode }) {
  const preferenceChanged = useRef(false);
  const [language, setLanguage] = useState<AppLanguage>("en");
  const [languageReady, setLanguageReady] = useState(false);
  const [currency, setCurrency] = useState<AppCurrency>("GTQ");
  const [country, setCountry] = useState<string | null>(null);
  const [countryReady, setCountryReady] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => {
      controller.abort();
      if (active) {
        setLanguageReady(true);
        setCountryReady(true);
      }
    }, 5000);
    let saved: string | null = null, savedCurrency: string | null = null;
    try { saved = localStorage.getItem(LANGUAGE_KEY); savedCurrency = localStorage.getItem(CURRENCY_KEY); } catch {}
    // Country determines the default, not the browser language. Without a
    // verified country, start in English; manual/account preferences still win.
    const initial = saved === "es" || saved === "en" ? saved : "en";
    activeLanguage = initial; activeCurrency = appCurrency(savedCurrency);
    setLanguage(initial); setCurrency(activeCurrency);
    if (saved === "es" || saved === "en") setLanguageReady(true);
    // Resolve the public country even with a saved language. The demo uses it
    // independently of the account currency; saved/manual preferences still win.
    void fetch("/api/locale", { signal: controller.signal, cache: "no-store" })
        .then(response => response.ok ? response.json() : null).then(result => {
          if (!active || controller.signal.aborted) return;
          setCountry(publicLocale(result?.country).country);
          if (!["es", "en"].includes(result?.language)) return;
          // A manual selection or restaurant preference made while loading wins.
          try { if (localStorage.getItem(LANGUAGE_KEY)) return; } catch {}
          if (preferenceChanged.current) return;
          activeLanguage = result.language; setLanguage(result.language);
        }).catch(() => {}).finally(() => {
          window.clearTimeout(timeout);
          if (active) {
            setLanguageReady(true);
            setCountryReady(true);
          }
        });
    return () => { active = false; window.clearTimeout(timeout); controller.abort(); };
  }, []);

  const setPreferences = useCallback((nextLanguage: unknown, nextCurrency: unknown) => {
    preferenceChanged.current = true;
    const safeLanguage = appLanguage(nextLanguage);
    const safeCurrency = appCurrency(nextCurrency);
    activeLanguage = safeLanguage;
    activeCurrency = safeCurrency;
    try { localStorage.setItem(LANGUAGE_KEY, safeLanguage); localStorage.setItem(CURRENCY_KEY, safeCurrency); } catch {}
    // Translating the complete dashboard can touch many labels. Mark the
    // provider update as non-urgent so the select/control paints immediately.
    startTransition(() => {
      setLanguage(safeLanguage);
      setLanguageReady(true);
      setCurrency(safeCurrency);
    });
  }, []);

  activeLanguage = language;
  activeCurrency = currency;

  useEffect(() => {
    document.documentElement.lang = language;
    translateElement(document.body, language);
    const pending = new Set<ParentNode>();
    let frame = 0;
    const flush = () => {
      frame = 0;
      const roots = Array.from(pending);
      pending.clear();
      for (const root of roots) translateElement(root, language);
    };
    const queue = (root: ParentNode) => {
      pending.add(root);
      if (!frame) frame = window.requestAnimationFrame(flush);
    };
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "attributes" && mutation.target instanceof Element)
          queue(mutation.target);
        if (mutation.type === "characterData" && mutation.target.parentNode)
          queue(mutation.target.parentNode);
        for (const node of Array.from(mutation.addedNodes))
          if (node instanceof Element) queue(node);
          else if (node.parentNode) queue(node.parentNode);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "title", "aria-label"] });
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      pending.clear();
    };
  }, [language]);

  const value = useMemo<Preferences>(() => ({
    language,
    languageReady,
    currency,
    country,
    countryReady,
    setPreferences,
    t: (text) => translate(text, language),
    money: (amount) => formatAppMoney(amount, currency, language),
  }), [language, languageReady, currency, country, countryReady, setPreferences]);

  return <AppPreferencesContext.Provider value={value}>{children}</AppPreferencesContext.Provider>;
}

export function useAppPreferences() {
  return useContext(AppPreferencesContext);
}
