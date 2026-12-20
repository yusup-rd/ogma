import { auth } from "@clerk/nextjs/server";
import { connection } from "next/server";

export async function fetchOwnerApi(path: string) {
  await connection();
  const apiOrigin = process.env.API_ORIGIN ?? "http://127.0.0.1:3001";
  const configured =
    process.env.NEXT_PUBLIC_OGMA_DEMO_MODE !== "true" &&
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY &&
    process.env.CLERK_SECRET_KEY;
  const token = configured ? await (await auth()).getToken() : null;
  return fetch(new URL(path, apiOrigin), {
    cache: "no-store",
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
    signal: AbortSignal.timeout(5000),
  });
}
