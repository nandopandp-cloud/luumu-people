import { defineRoute } from "@/server/http/route";
import { listPeerVacations } from "@/server/modules/vacations/service";

/** Férias aprovadas dos colegas da mesma área (só datas: sem saldo, pedidos ou comentários). */
export const GET = defineRoute({
  permission: "authenticated",
  handler: ({ actor }) => listPeerVacations(actor),
});
