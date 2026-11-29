import { UserRound } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { customerAvatar } from "@/lib/customer-avatar";

export function CustomerAvatar({ name, size = "default" }: {
  name?: string | null;
  size?: "sm" | "default";
}) {
  const { initials, background, foreground } = customerAvatar(name);
  return (
    <Avatar size={size} aria-hidden="true">
      <AvatarFallback className="font-semibold" style={{ backgroundColor: background, color: foreground }}>
        {initials || <UserRound className="size-4" />}
      </AvatarFallback>
    </Avatar>
  );
}

export function CustomerName({ name, size = "default" }: {
  name?: string | null;
  size?: "sm" | "default";
}) {
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-2 align-middle">
      <CustomerAvatar name={name} size={size} />
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}
