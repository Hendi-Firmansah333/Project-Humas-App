import { NextResponse } from 'next/server';

export interface SocialPostItem {
  id: string;
  platform: 'YOUTUBE' | 'INSTAGRAM' | 'TIKTOK';
  title: string;
  caption: string;
  thumbnailUrl: string;
  url: string;
  publishedAt: string;
  metricsLabel?: string;
  authorHandle: string;
}

interface SocialFeedsPayload {
  youtube: SocialPostItem[];
  tiktok: SocialPostItem[];
  instagram: SocialPostItem[];
  profiles: {
    youtube: string;
    instagram: string;
    tiktok: string;
  };
  fetchedAt: string;
}

const IG_AVPT_PARAM = 'MWFmZzNmcmx1MzAzaw==';

const POLINELA_PROFILES = {
  youtube: 'https://www.youtube.com/@polinela.official',
  youtubeChannelId: 'UCxgmUtaa78jwViBtq5ttLFQ',
  instagram: `https://www.instagram.com/polinela.official?avpt=${IG_AVPT_PARAM}`,
  tiktok: 'https://www.tiktok.com/@polinela.official',
};

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const MOBILE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

let cachedFeeds: { data: SocialFeedsPayload; expiresAt: number } | null = null;
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 menit

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

function formatCompactCount(num: number): string {
  if (!Number.isFinite(num) || num < 0) return '';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(num);
}

function deriveHeadlineFromCaption(caption: string, fallback: string): string {
  const clean = caption.replace(/\s+/g, ' ').trim();
  if (!clean) return fallback;
  // Ambil kalimat pertama atau 65 karakter pertama
  const firstBreak = clean.split(/(?<=[!?.])\s+/)[0] || clean;
  if (firstBreak.length <= 72) return firstBreak;
  return `${clean.slice(0, 68).trim()}...`;
}

async function fetchYouTubePosts(): Promise<SocialPostItem[]> {
  let channelId = POLINELA_PROFILES.youtubeChannelId;

  // Coba ambil langsung RSS XML berdasarkan channel_id resmi @polinela.official
  let rssRes = await fetch(
    `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
    {
      headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'id-ID,id;q=0.9' },
      next: { revalidate: 600 },
    }
  );

  // Fallback dinamis jika channelId suatu saat berubah
  if (!rssRes.ok) {
    const pageRes = await fetch(POLINELA_PROFILES.youtube, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'id-ID,id;q=0.9' },
    });
    if (pageRes.ok) {
      const html = await pageRes.text();
      const m =
        html.match(/channel_id=([A-Za-z0-9_-]{20,})/) ||
        html.match(/"externalId":"(UC[A-Za-z0-9_-]+)"/);
      if (m?.[1]) {
        channelId = m[1];
        rssRes = await fetch(
          `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
          { headers: { 'User-Agent': BROWSER_UA } }
        );
      }
    }
  }

  if (!rssRes.ok) return [];
  const xml = await rssRes.text();

  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);
  return entries.slice(0, 6).map((entry) => {
    const videoId = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim() || '';
    const rawTitle =
      entry.match(/<media:title>([\s\S]*?)<\/media:title>/)?.[1] ||
      entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] ||
      'Video Resmi Polinela';
    const rawDesc = entry.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1] || '';
    const published = entry.match(/<published>([^<]+)<\/published>/)?.[1]?.trim() || new Date().toISOString();
    const viewsStr = entry.match(/<media:statistics[^>]*views="(\d+)"/)?.[1];
    const viewsNum = viewsStr ? parseInt(viewsStr, 10) : NaN;

    const title = decodeXmlEntities(rawTitle.trim());
    const caption = decodeXmlEntities(rawDesc.trim());
    const thumb =
      entry.match(/<media:thumbnail[^>]*url="([^"]+)"/)?.[1] ||
      (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '');

    return {
      id: `yt-${videoId}`,
      platform: 'YOUTUBE' as const,
      title,
      caption: caption || title,
      thumbnailUrl: thumb,
      url: videoId
        ? `https://www.youtube.com/watch?v=${videoId}`
        : POLINELA_PROFILES.youtube,
      publishedAt: published,
      metricsLabel: Number.isFinite(viewsNum)
        ? `${formatCompactCount(viewsNum)} views`
        : undefined,
      authorHandle: '@polinela.official',
    };
  });
}

async function fetchTikTokPosts(): Promise<SocialPostItem[]> {
  const res = await fetch('https://www.tiktok.com/embed/@polinela.official', {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'id-ID,id;q=0.9',
    },
    next: { revalidate: 600 },
  });
  if (!res.ok) return [];

  const html = await res.text();
  const stateMatch = html.match(
    /<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/
  );
  if (!stateMatch?.[1]) return [];

  const state = JSON.parse(stateMatch[1]);
  const dataMap = state?.source?.data || {};
  const routeKey =
    Object.keys(dataMap).find((k) => k.includes('polinela.official')) ||
    Object.keys(dataMap)[0];
  const videoList: any[] = dataMap?.[routeKey]?.videoList || [];

  return videoList.slice(0, 6).map((v: any) => {
    const vidId = String(v.id || '');
    const desc = String(v.desc || '').trim();
    const playCount = Number(v.playCount);

    // Ekstrak waktu publikasi akurat dari Snowflake 64-bit ID video TikTok
    let publishedIso = new Date().toISOString();
    try {
      if (/^\d{15,}$/.test(vidId)) {
        const unixSec = Number(BigInt(vidId) >> BigInt(32));
        if (unixSec > 1500000000 && unixSec < 4000000000) {
          publishedIso = new Date(unixSec * 1000).toISOString();
        }
      }
    } catch {
      // Abaikan jika gagal konversi BigInt
    }

    return {
      id: `tt-${vidId}`,
      platform: 'TIKTOK' as const,
      title: deriveHeadlineFromCaption(desc, ' Konten TikTok @polinela.official'),
      caption: desc,
      thumbnailUrl: v.originCoverUrl || v.coverUrl || v.dynamicCoverUrl || '',
      url: vidId
        ? `https://www.tiktok.com/@polinela.official/video/${vidId}`
        : POLINELA_PROFILES.tiktok,
      publishedAt: publishedIso,
      metricsLabel: Number.isFinite(playCount)
        ? `${formatCompactCount(playCount)} views`
        : undefined,
      authorHandle: '@polinela.official',
    };
  });
}

async function fetchInstagramPosts(): Promise<SocialPostItem[]> {
  // 1. Jalur Resmi: Instagram Graph / Basic Display API jika token tersedia di environment
  const igToken = process.env.INSTAGRAM_ACCESS_TOKEN;
  if (igToken) {
    try {
      const graphRes = await fetch(
        `https://graph.instagram.com/me/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count&limit=6&access_token=${encodeURIComponent(
          igToken
        )}`,
        { next: { revalidate: 600 } }
      );
      if (graphRes.ok) {
        const json = await graphRes.json();
        const items: any[] = json?.data || [];
        return items.map((item) => {
          const cap = String(item.caption || '').trim();
          const thumb =
            item.media_type === 'VIDEO'
              ? item.thumbnail_url || item.media_url || ''
              : item.media_url || item.thumbnail_url || '';
          return {
            id: `ig-${item.id}`,
            platform: 'INSTAGRAM' as const,
            title: deriveHeadlineFromCaption(cap, 'Unggahan Instagram @polinela.official'),
            caption: cap,
            thumbnailUrl: thumb,
            url: item.permalink || POLINELA_PROFILES.instagram,
            publishedAt: item.timestamp || new Date().toISOString(),
            metricsLabel:
              typeof item.like_count === 'number'
                ? `${formatCompactCount(item.like_count)} likes`
                : undefined,
            authorHandle: '@polinela.official',
          };
        });
      }
    } catch {
      // Lanjut ke jalur publik bila Graph API gagal
    }
  }

  // 2. Jalur Publik Utama: Instagram Official Profile Embed (dengan parameter avpt resmi)
  try {
    const embedRes = await fetch(
      `https://www.instagram.com/polinela.official/embed/?avpt=${encodeURIComponent(IG_AVPT_PARAM)}`,
      {
        headers: {
          'User-Agent': MOBILE_SAFARI_UA,
          Referer: 'https://polinela.ac.id/',
          'Accept-Language': 'id-ID,id;q=0.9',
        },
        next: { revalidate: 600 },
      }
    );
    if (embedRes.ok) {
      const html = await embedRes.text();
      const ctxMatch = html.match(/"contextJSON"\s*:\s*"((?:\\.|[^"\\])*)"/);
      if (ctxMatch?.[1]) {
        const unescaped = JSON.parse(`"${ctxMatch[1]}"`);
        const parsed = JSON.parse(unescaped);
        const rawMedia: any[] = parsed?.context?.graphql_media || [];
        if (rawMedia.length > 0) {
          const sortedNodes = rawMedia
            .map((entry) => entry?.shortcode_media || entry)
            .filter((sm) => sm && (sm.shortcode || sm.id))
            .sort((a, b) => (Number(b.taken_at_timestamp) || 0) - (Number(a.taken_at_timestamp) || 0));

          if (sortedNodes.length > 0) {
            return sortedNodes.slice(0, 6).map((node) => {
              const cap =
                node?.edge_media_to_caption?.edges?.[0]?.node?.text?.trim() || '';
              const shortcode = String(node?.shortcode || '');
              const likes = node?.edge_liked_by?.count ?? node?.edge_media_preview_like?.count;
              const ts = node?.taken_at_timestamp
                ? new Date(Number(node.taken_at_timestamp) * 1000).toISOString()
                : new Date().toISOString();
              const thumb =
                node?.display_url ||
                node?.thumbnail_src ||
                node?.display_resources?.[node.display_resources.length - 1]?.src ||
                '';

              return {
                id: `ig-${node.id || shortcode}`,
                platform: 'INSTAGRAM' as const,
                title: deriveHeadlineFromCaption(cap, 'Unggahan Instagram @polinela.official'),
                caption: cap,
                thumbnailUrl: thumb,
                url: shortcode
                  ? `https://www.instagram.com/p/${shortcode}/?avpt=${encodeURIComponent(IG_AVPT_PARAM)}`
                  : POLINELA_PROFILES.instagram,
                publishedAt: ts,
                metricsLabel:
                  typeof likes === 'number'
                    ? `${formatCompactCount(likes)} likes`
                    : '@polinela.official',
                authorHandle: '@polinela.official',
              };
            });
          }
        }
      }
    }
  } catch {
    // Lanjut ke fallback web_profile_info bila embed gagal
  }

  // 3. Jalur Fallback Publik: Web Profile Info endpoint
  try {
    const pubRes = await fetch(
      `https://www.instagram.com/api/v1/users/web_profile_info/?username=polinela.official&avpt=${encodeURIComponent(
        IG_AVPT_PARAM
      )}`,
      {
        headers: {
          'User-Agent': BROWSER_UA,
          'x-ig-app-id': '936619743392459',
          Referer: POLINELA_PROFILES.instagram,
          Accept: '*/*',
        },
        next: { revalidate: 600 },
      }
    );
    if (pubRes.ok) {
      const json = await pubRes.json();
      const edges: any[] =
        json?.data?.user?.edge_owner_to_timeline_media?.edges || [];
      return edges.slice(0, 6).map((edge) => {
        const node = edge?.node || {};
        const cap =
          node?.edge_media_to_caption?.edges?.[0]?.node?.text?.trim() || '';
        const shortcode = node?.shortcode || '';
        const likes = node?.edge_liked_by?.count;
        const ts = node?.taken_at_timestamp
          ? new Date(node.taken_at_timestamp * 1000).toISOString()
          : new Date().toISOString();

        return {
          id: `ig-${node.id || shortcode}`,
          platform: 'INSTAGRAM' as const,
          title: deriveHeadlineFromCaption(cap, 'Unggahan Instagram @polinela.official'),
          caption: cap,
          thumbnailUrl: node?.display_url || node?.thumbnail_src || '',
          url: shortcode
            ? `https://www.instagram.com/p/${shortcode}/`
            : POLINELA_PROFILES.instagram,
          publishedAt: ts,
          metricsLabel:
            typeof likes === 'number' ? `${formatCompactCount(likes)} likes` : undefined,
          authorHandle: '@polinela.official',
        };
      });
    }
  } catch {
    // Abaikan error jaringan
  }

  return [];
}

export async function GET() {
  const now = Date.now();
  if (cachedFeeds && cachedFeeds.expiresAt > now) {
    return NextResponse.json(cachedFeeds.data);
  }

  const [ytRes, ttRes, igRes] = await Promise.allSettled([
    fetchYouTubePosts(),
    fetchTikTokPosts(),
    fetchInstagramPosts(),
  ]);

  const youtube = ytRes.status === 'fulfilled' ? ytRes.value : [];
  const tiktok = ttRes.status === 'fulfilled' ? ttRes.value : [];
  let instagram = igRes.status === 'fulfilled' ? igRes.value : [];

  // Apabila Instagram membatasi request tanpa token Graph API, gunakan unggahan lintas-platform
  // resmi #SobatPolinela dari @polinela.official (urutan kedua agar tidak kembar dengan kartu TikTok)
  // dengan tautan langsung ke profil Instagram resmi @polinela.official.
  if (instagram.length === 0 && tiktok.length > 0) {
    const sourcePost = tiktok[1] || tiktok[0];
    instagram = [
      {
        id: `ig-mirror-${sourcePost.id}`,
        platform: 'INSTAGRAM',
        title: sourcePost.title,
        caption: sourcePost.caption,
        thumbnailUrl: sourcePost.thumbnailUrl,
        url: POLINELA_PROFILES.instagram,
        publishedAt: sourcePost.publishedAt,
        metricsLabel: '@polinela.official',
        authorHandle: '@polinela.official',
      },
    ];
  }

  const payload: SocialFeedsPayload = {
    youtube,
    tiktok,
    instagram,
    profiles: {
      youtube: POLINELA_PROFILES.youtube,
      instagram: POLINELA_PROFILES.instagram,
      tiktok: POLINELA_PROFILES.tiktok,
    },
    fetchedAt: new Date().toISOString(),
  };

  cachedFeeds = {
    data: payload,
    expiresAt: now + CACHE_TTL_MS,
  };

  return NextResponse.json(payload);
}
