"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { useRouter } from "next/navigation";
import { getDict, LANG_COOKIE, type Dict, type Lang } from "./index";

type Ctx = { lang: Lang; t: Dict; setLang: (l: Lang) => void };

const LanguageContext = createContext<Ctx | null>(null);

export function LanguageProvider({
  initialLang,
  children,
}: {
  initialLang: Lang;
  children: React.ReactNode;
}) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const router = useRouter();

  const setLang = useCallback(
    (l: Lang) => {
      const safe: Lang = l === "en" ? "en" : "bn";
      setLangState(safe);
      const secureFlag =
        typeof window !== "undefined" && window.location.protocol === "https:" ? "; secure" : "";
      document.cookie = `${LANG_COOKIE}=${safe}; path=/; max-age=31536000; samesite=lax${secureFlag}`;
      document.documentElement.lang = safe;
      router.refresh();
    },
    [router],
  );

  return (
    <LanguageContext.Provider value={{ lang, t: getDict(lang), setLang }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLang(): Ctx {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useLang must be used within LanguageProvider");
  return ctx;
}
