type NamedMember = { firstName?: string | null; lastName?: string | null };

export function memberName({ firstName, lastName }: NamedMember): string {
  return `${firstName ?? ""} ${lastName ?? ""}`.trim();
}

export function memberNameOrEmail(member: NamedMember & { email: string }): string {
  return memberName(member) || member.email;
}
