import { connection } from "next/server";
import { handleVerifyCode } from "@/lib/auth";

export async function POST(request: Request) {
  await connection();
  return handleVerifyCode(request);
}
