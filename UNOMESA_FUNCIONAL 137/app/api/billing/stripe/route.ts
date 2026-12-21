import { webhook } from "@/lib/billing-stripe-provider";
import type { NextRequest } from "next/server";
export const runtime = "nodejs";
export const maxDuration = 60;
export function POST(req: NextRequest) {
  return webhook(req);
}
