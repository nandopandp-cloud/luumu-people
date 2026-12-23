import { Bell } from "lucide-react";
import { Suspense, type ReactNode } from "react";
import { Skeleton } from "@/design-system/components/feedback";
import { hasPermissionAnywhere } from "@/server/authz/policy";
import { getCurrentActor, getMyMoodToday, getUnreadNotificationCount } from "@/server/dal";
import { getMyProfile } from "@/server/modules/people/service";
import { NotificationBell } from "@/features/notifications/bell";
import { CommandPalette } from "@/features/search/command-palette";
import { toMoodView } from "@/features/wellbeing/events";
import { MoodDialogHost } from "@/features/wellbeing/mood-dialog";
import { MoodTopbarBadge } from "@/features/wellbeing/mood-indicators";
import { MobileMenuButton } from "./mobile-menu";
import { UserMenu } from "./user-menu";

/**
 * Barra superior: busca, notificações, conta e o sentimento do dia. A parte que depende da sessão
 * fica atrás de <Suspense> (Cache Components: o resto vai no static shell).
 */
export function Topbar({
  searchPlaceholder,
  environment,
  mobileNav,
}: {
  searchPlaceholder: string;
  environment: "employee" | "management";
  /** Navegação exibida na gaveta mobile (somente gestão; colaborador usa a barra inferior). */
  mobileNav?: ReactNode;
}) {
  return (
    <header className="flex items-center gap-3 pb-6 sm:gap-4">
      {mobileNav ? <MobileMenuButton>{mobileNav}</MobileMenuButton> : null}
      <CommandPalette placeholder={searchPlaceholder} context={environment} />
      <div className="ml-auto flex items-center gap-3 sm:gap-5">
        <Suspense fallback={<BellPlaceholder />}>
          <TopbarBell />
        </Suspense>
        <span aria-hidden className="hidden h-10 w-px bg-line sm:block" />
        <Suspense fallback={<UserMenuSkeleton />}>
          <TopbarUser environment={environment} />
        </Suspense>
      </div>
    </header>
  );
}

/** Sino com o contador de não lidas (a lista é carregada ao abrir). */
async function TopbarBell() {
  const actor = await getCurrentActor();
  if (!actor) return <BellPlaceholder />;
  return <NotificationBell initialUnread={await getUnreadNotificationCount()} />;
}

function BellPlaceholder() {
  return (
    <span aria-hidden className="flex size-12 items-center justify-center rounded-full border border-line bg-white text-neutral-700 shadow-sm">
      <Bell className="size-5" />
    </span>
  );
}

async function TopbarUser({ environment }: { environment: "employee" | "management" }) {
  const actor = await getCurrentActor();
  if (!actor) return null;
  const [profile, mood] = await Promise.all([getMyProfile(actor), getMyMoodToday()]);
  const today = mood ? toMoodView(mood) : null;
  return (
    <div className="relative">
      <UserMenu
        name={profile.preferredName || profile.name}
        subtitle={profile.position ?? profile.orgUnit ?? ""}
        image={profile.image}
        environment={environment}
        canManage={hasPermissionAnywhere(actor, "management.access")}
        canViewAs={actor.canViewAs === true}
      />
      {/* Sentimento do dia: selo sobre o avatar e o modal (abre sozinho no 1º acesso do dia; no "ver como", nunca). */}
      {today ? (
        <>
          <MoodTopbarBadge today={today} />
          {actor.viewAs ? null : <MoodDialogHost today={today} />}
        </>
      ) : null}
    </div>
  );
}

function UserMenuSkeleton() {
  return (
    <div className="flex items-center gap-3" aria-hidden>
      <Skeleton className="size-12 rounded-full" />
      <div className="hidden space-y-1.5 sm:block">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-3 w-16" />
      </div>
    </div>
  );
}
