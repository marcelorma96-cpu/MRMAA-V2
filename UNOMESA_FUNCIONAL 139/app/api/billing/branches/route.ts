import type { NextRequest } from "next/server";
import { dispatchBilling } from "@/lib/billing-provider";
export const runtime = "nodejs";
export const maxDuration = 60;
export function POST(req: NextRequest) {
  return dispatchBilling("branches", req);
}
