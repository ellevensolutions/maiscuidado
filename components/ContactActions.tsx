import { mapHref, siteHref, telHref, whatsHref, type CareContact } from "@/lib/contacts";

/** Botões grandes para falar com o contato: ligar, WhatsApp, mapa, site, e-mail. */
export function ContactActions({ c, compact }: { c: CareContact; compact?: boolean }) {
  const links = [
    telHref(c.phone) && { href: telHref(c.phone)!, label: "Ligar", icon: "📞" },
    whatsHref(c.whatsapp) && { href: whatsHref(c.whatsapp)!, label: "WhatsApp", icon: "💬" },
    mapHref(c.address) && { href: mapHref(c.address)!, label: "Mapa", icon: "📍" },
    siteHref(c.website) && { href: siteHref(c.website)!, label: "Site", icon: "🌐" },
    c.email && { href: `mailto:${c.email}`, label: "E-mail", icon: "✉️" },
  ].filter(Boolean) as { href: string; label: string; icon: string }[];
  if (!links.length) return null;
  return (
    <div className={`grid gap-2 ${compact || links.length >= 3 ? "grid-cols-3" : links.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
      {links.map((l) => (
        <a
          key={l.label}
          href={l.href}
          target={l.href.startsWith("http") ? "_blank" : undefined}
          rel="noreferrer"
          className="btn-secondary flex-col gap-0.5 py-2 text-sm"
        >
          <span className="text-xl">{l.icon}</span>
          {l.label}
        </a>
      ))}
    </div>
  );
}
