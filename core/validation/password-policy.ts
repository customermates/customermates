export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

const COMMON_PASSWORD_WORDS = new Set([
  "abc",
  "admin",
  "administrator",
  "baseball",
  "changeme",
  "customermates",
  "dragon",
  "football",
  "freedom",
  "geheim",
  "hallo",
  "hello",
  "iloveyou",
  "letmein",
  "login",
  "master",
  "monkey",
  "passwort",
  "password",
  "princess",
  "qwerty",
  "qwertz",
  "secret",
  "sommer",
  "summer",
  "sunshine",
  "test",
  "welcome",
  "whatever",
  "willkommen",
  "winter",
]);

const LOOK_ALIKES: Record<string, string> = {
  "@": "a",
  "4": "a",
  "3": "e",
  "1": "i",
  "!": "i",
  "0": "o",
  $: "s",
  "5": "s",
  "7": "t",
};

const SPECIAL_CHARACTER = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/;

export type PasswordProblem = "invalid" | "guessable";

function readsAsCommonWord(password: string): boolean {
  const core = password.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
  const plain = [...core].map((character) => LOOK_ALIKES[character] ?? character).join("");
  return COMMON_PASSWORD_WORDS.has(core) || COMMON_PASSWORD_WORDS.has(plain);
}

function containsAddress(password: string, email: string | null | undefined): boolean {
  const address = email?.trim().toLowerCase();
  if (!address) return false;
  const lower = password.toLowerCase();
  const localPart = address.split("@")[0] ?? "";
  return lower.includes(address) || (localPart.length >= 4 && lower.includes(localPart));
}

export function passwordProblem(password: string, email?: string | null): PasswordProblem | null {
  const composed =
    password.length >= PASSWORD_MIN_LENGTH &&
    password.length <= PASSWORD_MAX_LENGTH &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /\d/.test(password) &&
    SPECIAL_CHARACTER.test(password);
  if (!composed) return "invalid";
  if (readsAsCommonWord(password) || containsAddress(password, email)) return "guessable";
  return null;
}
