import { connection } from "next/server";
import { handleGetBreakfast } from "@/lib/breakfast";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await context.params;
  return handleGetBreakfast(request, id);
}
