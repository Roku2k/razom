import { connection } from "next/server";
import { handleListInterests } from "@/lib/profile";

export async function GET(request: Request) {
  await connection();
  return handleListInterests(request);
}
