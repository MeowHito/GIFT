/**
 * Smart Song URL Parser
 * Supports YouTube (watch, youtu.be, shorts, music.youtube), Spotify, Apple Music,
 * SoundCloud, and direct audio/video URLs.
 */

export function parseSongLink(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { provider: 'unknown', embedUrl: null, originalUrl: '' };
  }

  let input = rawUrl.trim();
  if (!/^https?:\/\//i.test(input)) {
    input = 'https://' + input;
  }

  let url;
  try {
    url = new URL(input);
  } catch {
    return { provider: 'unknown', embedUrl: null, originalUrl: rawUrl.trim() };
  }

  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const pathname = url.pathname;

  // 1. YouTube / YouTube Music / Shorts / youtu.be
  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtu.be'
  ) {
    let videoId = null;
    if (host === 'youtu.be') {
      videoId = pathname.split('/').filter(Boolean)[0];
    } else if (pathname.startsWith('/shorts/')) {
      videoId = pathname.split('/')[2];
    } else if (pathname.startsWith('/embed/')) {
      videoId = pathname.split('/')[2];
    } else {
      videoId = url.searchParams.get('v');
    }

    // Parse start time if provided (t=45 or t=1m20s)
    let startSec = 0;
    const t = url.searchParams.get('t') || url.searchParams.get('start');
    if (t) {
      if (/^\d+$/.test(t)) {
        startSec = parseInt(t, 10);
      } else {
        const m = t.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
        if (m) {
          startSec = (parseInt(m[1] || '0', 10) * 3600) +
                     (parseInt(m[2] || '0', 10) * 60) +
                     parseInt(m[3] || '0', 10);
        }
      }
    }

    if (videoId && /^[a-zA-Z0-9_-]{6,16}$/.test(videoId)) {
      const startParam = startSec > 0 ? `&start=${startSec}` : '';
      return {
        provider: 'youtube',
        label: host === 'music.youtube.com' ? 'YouTube Music' : 'YouTube',
        videoId,
        embedUrl: `https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1&autoplay=1${startParam}`,
        previewEmbedUrl: `https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1${startParam}`,
        originalUrl: url.toString(),
      };
    }
  }

  // 2. Spotify (track / album / playlist / episode)
  if (host === 'open.spotify.com' || host === 'play.spotify.com') {
    const cleanPath = pathname.replace(/^\/intl-[a-z-]+/, '');
    const match = cleanPath.match(/^\/(track|album|playlist|episode)\/([a-zA-Z0-9]+)/);
    if (match) {
      const kind = match[1];
      const id = match[2];
      return {
        provider: 'spotify',
        label: 'Spotify',
        kind,
        embedUrl: `https://open.spotify.com/embed/${kind}/${id}?utm_source=generator&theme=0`,
        previewEmbedUrl: `https://open.spotify.com/embed/${kind}/${id}?utm_source=generator&theme=0`,
        height: kind === 'track' ? 152 : 352,
        originalUrl: url.toString(),
      };
    }
  }

  // 3. Apple Music
  if (host === 'music.apple.com' || host === 'embed.music.apple.com') {
    const isSong = url.searchParams.has('i');
    const embedUrl = `https://embed.music.apple.com${pathname}${url.search}`;
    return {
      provider: 'apple',
      label: 'Apple Music',
      embedUrl,
      previewEmbedUrl: embedUrl,
      height: isSong ? 175 : 420,
      originalUrl: url.toString(),
    };
  }

  // 4. Direct audio or video link
  if (/\.(mp3|m4a|wav|ogg|aac)(\?|$)/i.test(pathname)) {
    return {
      provider: 'audio',
      label: 'Audio Track',
      embedUrl: url.toString(),
      previewEmbedUrl: url.toString(),
      originalUrl: url.toString(),
    };
  }
  if (/\.(mp4|webm|mov)(\?|$)/i.test(pathname)) {
    return {
      provider: 'video',
      label: 'Video Clip',
      embedUrl: url.toString(),
      previewEmbedUrl: url.toString(),
      originalUrl: url.toString(),
    };
  }

  // 5. Fallback external music link (e.g. SoundCloud, Joox, TikTok, etc.)
  return {
    provider: 'link',
    label: host,
    embedUrl: null,
    originalUrl: url.toString(),
  };
}
