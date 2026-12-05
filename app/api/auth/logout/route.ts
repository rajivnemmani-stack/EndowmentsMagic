import { logout, open } from "@/modules/identity";

export const POST = open(async () => {
  await logout();
});
