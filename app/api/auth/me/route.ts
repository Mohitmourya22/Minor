import { currentUser } from "@clerk/nextjs/server";
import { json, route, unauthorized } from "@/lib/server/http";
import { requireUserId } from "@/lib/server/auth";

export const GET = route(async () => {
  await requireUserId(); // 401 if signed out + per-user rate limit
  const user = await currentUser();
  if (!user) throw unauthorized();
  return json({
    id: user.id,
    email: user.primaryEmailAddress?.emailAddress ?? "",
    name: [user.firstName, user.lastName].filter(Boolean).join(" "),
  });
});
