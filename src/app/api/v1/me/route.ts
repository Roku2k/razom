import { connection } from "next/server";
import { handleGetMe, handleUpdateMe } from "@/lib/profile";

export async function GET(request: Request) {
  await connection();
  return handleGetMe(request);
}

export async function PATCH(request: Request) {
  await connection();
  return handleUpdateMe(request);
}
