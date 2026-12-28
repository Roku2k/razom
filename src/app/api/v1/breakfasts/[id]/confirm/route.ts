import { connection } from "next/server";
import { handleConfirm } from "@/lib/breakfast";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await context.params;
  return handleConfirm(request, id);
}
