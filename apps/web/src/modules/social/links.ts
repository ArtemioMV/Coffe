export type SocialLinks = {
  facebook: string | null;
  instagram: string | null;
  tiktok: string | null;
  instagramPost: string | null;
  tiktokVideo: string | null;
};

export type SocialSettings = SocialLinks & { version: number };

const instagramPostPath = /^(?:\/[\w.]+)?(\/(?:p|reel)\/[\w-]+)\/?$/;
const tiktokVideoPath = /^\/@[\w.-]+\/video\/(\d{15,21})\/?$/;
// Acepta páginas (/nombre/) y publicaciones (/posts/..., /videos/..., /photos/..., /reel/..., /permalink.php, /photo.php, /watch/)
const facebookPath = /^\/[\w.-]+\/?$|^(?:\/[\w.-]+)?\/(?:posts|videos|photos|reel)\/[\w.-]+\/?$|^\/(?:reel|watch)\/[\w.-]+\/?$|^\/(?:permalink|photo)(?:\.php|\/)?$/;

export function isFacebookPost(value: string) {
  try {
    const url = new URL(value);
    return /\/(?:posts|videos|photos|reel)\/|(?:\/permalink|\/photo|\/watch)(?:\.php|\/)?/i.test(url.pathname);
  } catch {
    return false;
  }
}

const fields = {
  facebook: { hosts: ["facebook.com", "www.facebook.com", "web.facebook.com"], path: facebookPath },
  instagram: { hosts: ["instagram.com", "www.instagram.com"], path: /^\/[\w.]+\/?$/ },
  tiktok: { hosts: ["tiktok.com", "www.tiktok.com"], path: /^\/@[\w.-]+\/?$/ },
  instagramPost: { hosts: ["instagram.com", "www.instagram.com"], path: instagramPostPath },
  tiktokVideo: { hosts: ["tiktok.com", "www.tiktok.com"], path: tiktokVideoPath }
};

export function extractSocialUrls(value: string | null | undefined): string[] {
  if (!value) return [];
  return value.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
}

export function parseSocialUrl(key: keyof SocialLinks, value: string) {
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password) return null;
  const { hosts, path } = fields[key];
  if (!hosts.includes(url.hostname) || !path.test(url.pathname)) return null;
  if (key === "instagramPost") {
    const match = instagramPostPath.exec(url.pathname);
    return match ? `https://${hosts[1]}${match[1]}/` : null;
  }
  if (key === "facebook") {
    const search = url.search ?? "";
    return `https://${hosts[1]}${url.pathname}${search}`;
  }
  return `https://${hosts[1]}${url.pathname}`;
}

export function socialEmbed(key: Exclude<keyof SocialLinks, "instagram">, value: string) {
  const source = parseSocialUrl(key, value);
  if (!source) return null;

  const url = new URL(source);
  const { pathname } = url;
  if (key === "facebook") {
    if (isFacebookPost(source)) {
      const isVideo = /\/(?:videos|reel)\/|\/watch/i.test(pathname);
      const plugin = isVideo ? "video.php" : "post.php";
      const query = new URLSearchParams({
        href: source,
        width: "350",
        show_text: isVideo ? "false" : "true"
      });
      return `https://www.facebook.com/plugins/${plugin}?${query}`;
    }
    const query = new URLSearchParams({
      href: source,
      tabs: "timeline",
      width: "280",
      height: "540",
      show_facepile: "false"
    });
    return `https://www.facebook.com/plugins/page.php?${query}`;
  }
  if (key === "instagramPost") return `https://www.instagram.com${pathname.replace(/\/$/, "")}/embed/`;
  if (key === "tiktok") return `https://www.tiktok.com/embed${pathname.replace(/\/$/, "")}`;
  return `https://www.tiktok.com/player/v1/${tiktokVideoPath.exec(pathname)![1]}`;
}
