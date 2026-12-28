import { connection } from "next/server";
import { handleJoin } from "@/lib/breakfast";

export async function POST(request: Request) {
  await connection();
  return handleJoin(request);
}
