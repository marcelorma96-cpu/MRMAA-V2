"use client";
import { useState } from "react";
import { localDateISO } from "@/lib/local-date";

export function useReservationPeriod(focusedDay?: string | null) {
  const today = localDateISO();
  const [mode, setMode] = useState<"today" | "single" | "range" | "all">(focusedDay ? "single" : "today");
  const [date, setDate] = useState(focusedDay || today);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const navigationDate = mode === "range" ? from : mode === "single" ? date : today;
  return { mode, setMode, date, setDate, from, setFrom, to, setTo, navigationDate };
}
