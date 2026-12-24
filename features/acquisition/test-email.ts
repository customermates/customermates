import { emailDomain } from "./business-email";

import { SUPPORT_EMAIL } from "@/core/config/brand";

const TEST_DOMAINS: ReadonlySet<string | null> = new Set([
  emailDomain(SUPPORT_EMAIL),
  "example.com",
  "example.net",
  "example.org",
  "mailinator.com",
  "test.com",
]);
const TEST_DOMAIN_ENDING = /\.(?:example|test)$/u;
const TEST_MAILBOX = /(?:^|[._+-])(?:check|demo|e2e|probe|qa|staging|test|testing|tests)(?:[._+-]|\d|@)/iu;

export function isTestEmail(email: string): boolean {
  const domain = emailDomain(email);
  const mailbox = email.slice(0, email.lastIndexOf("@") + 1);
  return TEST_DOMAINS.has(domain) || TEST_DOMAIN_ENDING.test(domain ?? "") || TEST_MAILBOX.test(mailbox);
}
