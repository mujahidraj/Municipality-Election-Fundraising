import { cookies } from "next/headers";
import { LANG_COOKIE, parseLang, type Lang } from "./index";

export async function getServerLang(): Promise<Lang> {
  const c = await cookies();
  return parseLang(c.get(LANG_COOKIE)?.value);
}
