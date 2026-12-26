import { connection } from "next/server";
import { handleRequestCode } from "@/lib/auth";

export async function POST(request: Request) {
  await connection();
  return handleRequestCode(request);
}
