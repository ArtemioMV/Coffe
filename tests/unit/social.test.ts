import { describe, expect, it } from "vitest";
import { extractSocialUrls, isFacebookPost, parseSocialUrl, socialEmbed } from "../../apps/web/src/modules/social/links";

describe("social links y embeds", () => {
  it("extrae múltiples URLs de cadenas con saltos de línea y comas", () => {
    expect(extractSocialUrls(null)).toEqual([]);
    expect(extractSocialUrls("")).toEqual([]);
    expect(extractSocialUrls("https://www.tiktok.com/@posada/video/1234567890123456789")).toEqual([
      "https://www.tiktok.com/@posada/video/1234567890123456789"
    ]);
    expect(extractSocialUrls("https://tiktok.com/@posada/video/1111111111111111111\nhttps://tiktok.com/@posada/video/2222222222222222222")).toEqual([
      "https://tiktok.com/@posada/video/1111111111111111111",
      "https://tiktok.com/@posada/video/2222222222222222222"
    ]);
  });

  it("detecta publicaciones y páginas de Facebook correctamente", () => {
    expect(isFacebookPost("https://www.facebook.com/posadacajamarquina/")).toBe(false);
    expect(isFacebookPost("https://www.facebook.com/posadacajamarquina/posts/pfbid02bXyz")).toBe(true);
    expect(isFacebookPost("https://www.facebook.com/posadacajamarquina/videos/1234567890/")).toBe(true);
    expect(isFacebookPost("https://www.facebook.com/reel/1234567890/")).toBe(true);
    expect(isFacebookPost("https://www.facebook.com/permalink.php?story_fbid=123&id=456")).toBe(true);
  });

  it("genera embed de plugins de Facebook según sea publicación o página", () => {
    const pageSrc = socialEmbed("facebook", "https://www.facebook.com/posadacajamarquina/");
    expect(pageSrc).toContain("plugins/page.php");
    expect(pageSrc).toContain("tabs=timeline");

    const postSrc = socialEmbed("facebook", "https://www.facebook.com/posadacajamarquina/posts/pfbid02bXyz");
    expect(postSrc).toContain("plugins/post.php");
    expect(postSrc).toContain("show_text=true");

    const videoSrc = socialEmbed("facebook", "https://www.facebook.com/reel/1234567890/");
    expect(videoSrc).toContain("plugins/video.php");
    expect(videoSrc).toContain("show_text=false");
  });

  it("genera embed para video de TikTok y publicación de Instagram", () => {
    const tiktokSrc = socialEmbed("tiktokVideo", "https://www.tiktok.com/@posadacajamarquina/video/7374828392019283921");
    expect(tiktokSrc).toBe("https://www.tiktok.com/player/v1/7374828392019283921");

    const instaSrc = socialEmbed("instagramPost", "https://www.instagram.com/reel/DJu4_fpSaXW/");
    expect(instaSrc).toBe("https://www.instagram.com/reel/DJu4_fpSaXW/embed/");
  });
});
