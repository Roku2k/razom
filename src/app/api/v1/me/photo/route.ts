import { connection } from "next/server";
import { handleUploadPhoto } from "@/lib/profile";

export async function PUT(request: Request) {
  await connection();
  return handleUploadPhoto(request);
}
