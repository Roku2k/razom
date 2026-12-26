import { connection } from "next/server";
import { handleLogout } from "@/lib/auth";

export async function POST(request: Request) {
  await connection();
  return handleLogout(request);
}
