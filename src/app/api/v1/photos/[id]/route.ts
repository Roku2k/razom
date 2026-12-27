import { connection } from "next/server";
import { handleGetPhoto } from "@/lib/profile";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await context.params;
  return handleGetPhoto(request, id);
}
