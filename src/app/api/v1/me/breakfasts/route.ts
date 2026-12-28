import { connection } from "next/server";
import { handleListMyBreakfasts } from "@/lib/breakfast";

export async function GET(request: Request) {
  await connection();
  return handleListMyBreakfasts(request);
}
