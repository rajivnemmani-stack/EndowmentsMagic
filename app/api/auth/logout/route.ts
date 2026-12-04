import { open } from "@/lib/api";
import { logout } from "@/lib/auth";

export const POST = open(async () => {
  await logout();
});
