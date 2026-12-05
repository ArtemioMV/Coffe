import { connection } from "next/server";
import { socialSettings } from "./service";
import { extractSocialUrls, isFacebookPost, socialEmbed } from "./links";
import { SocialCarousel, type SocialItem } from "./social-carousel";

const profiles = [
  { key: "facebook", label: "Facebook" },
  { key: "instagram", label: "Instagram" },
  { key: "tiktok", label: "TikTok" }
] as const;

export async function SocialSection() {
  await connection();
  const settings = await socialSettings().catch(error => {
    console.error("social_settings_unavailable", error instanceof Error ? error.name : "unknown");
    return null;
  });
  if (!settings) return null;

  const items: SocialItem[] = [];

  // Instagram
  const igPosts = extractSocialUrls(settings.instagramPost);
  for (const href of igPosts) {
    const src = socialEmbed("instagramPost", href);
    if (src) {
      items.push({
        id: `ig-${href}`,
        network: "Instagram",
        title: "Publicación de Instagram",
        href,
        src
      });
    }
  }

  // Facebook
  const fbPosts = extractSocialUrls(settings.facebook);
  for (const href of fbPosts) {
    const src = socialEmbed("facebook", href);
    if (src) {
      const isFbPost = isFacebookPost(href);
      items.push({
        id: `fb-${href}`,
        network: "Facebook",
        title: isFbPost ? "Publicación de Facebook" : "Publicaciones de Facebook",
        href,
        src
      });
    }
  }

  // TikTok
  const ttVideos = extractSocialUrls(settings.tiktokVideo);
  if (ttVideos.length > 0) {
    for (const href of ttVideos) {
      const src = socialEmbed("tiktokVideo", href);
      if (src) {
        items.push({
          id: `tt-${href}`,
          network: "TikTok",
          title: "Video de TikTok",
          href,
          src
        });
      }
    }
  } else if (settings.tiktok) {
    const src = socialEmbed("tiktok", settings.tiktok);
    if (src) {
      items.push({
        id: "tt-profile",
        network: "TikTok",
        title: "Perfil de TikTok",
        href: settings.tiktok,
        src
      });
    }
  }

  const hasProfiles = profiles.some(({ key }) => Boolean(settings[key]));
  if (!hasProfiles && items.length === 0) return null;

  return (
    <section className="posada-section social-section" aria-labelledby="social-title">
      <div className="section-header">
        <h2 id="social-title">Visita nuestras redes</h2>
      </div>
      <div className="sr-only">
        {profiles.map(({ key, label }) => {
          const href = settings[key];
          const profileHref = href && href.split("\n")[0];
          return profileHref && (
            <a key={key} href={profileHref} target="_blank" rel="noopener noreferrer">
              {label}
            </a>
          );
        })}
      </div>
      <SocialCarousel items={items} />
    </section>
  );
}
