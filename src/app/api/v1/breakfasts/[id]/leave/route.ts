import { connection } from "next/server";
import { handleLeave } from "@/lib/breakfast";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await context.params;
  return handleLeave(request, id);
}
