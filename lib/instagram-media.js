import { createInstagramWeb, findInstagramPageData, INSTAGRAM_ORIGIN } from './instagram-web.js'

const instagramHosts = new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com'])
const postPath = /^\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]+)\/?$/
const sharePath = /^\/share\/(?:(?:p|reel|reels)\/)?[\w-]+\/?$/

function instagramUrl(value, base) {
  let url
  try { url = new URL(value, base) } catch {}
  if (!url || !['https:', 'http:'].includes(url.protocol) || !instagramHosts.has(url.hostname) ||
      url.port || url.username || url.password) {
    throw new Error('Pegá un enlace de una publicación o un reel de Instagram.')
  }
  return url
}

function isMediaUrl(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return false
  const { protocol, hostname, username, password, port } = new URL(value)
  return protocol === 'https:' && !username && !password && !port &&
    /(^|\.)(?:cdninstagram\.com|fbcdn\.net)$/.test(hostname)
}

function extractMedia(post) {
  if (!post) return []
  const carousel = Array.isArray(post.carousel_media) ? post.carousel_media : []
  if (!carousel.length && Number(post.media_type) === 8) return []
  const slides = carousel.length ? carousel : [post]
  const items = slides.map((slide) => {
    if (!slide) return null
    const isVideo = Number(slide.media_type) === 2 || slide.is_video === true || Boolean(slide.video_versions?.length)
    const candidates = isVideo ? slide.video_versions : slide.image_versions2?.candidates
    const url = (Array.isArray(candidates) ? candidates.find((candidate) => isMediaUrl(candidate?.url))?.url : null) ||
      (!isVideo && isMediaUrl(slide.display_uri) ? slide.display_uri : null)
    return url ? { url, type: isVideo ? 'video' : 'image' } : null
  })
  return items.every(Boolean) ? items : []
}

export async function fetchInstagramMedia(link, options) {
  let url = instagramUrl(link)
  const web = await createInstagramWeb(options)
  for (let redirects = 0; redirects < 3 && sharePath.test(url.pathname); redirects++) {
    const { redirect } = await web.page(url.pathname + url.search)
    if (!redirect) throw new Error('Instagram no resolvió el enlace compartido. Probá con el enlace de la publicación.')
    url = instagramUrl(redirect, INSTAGRAM_ORIGIN)
  }
  const shortcode = sharePath.test(url.pathname) ? null : url.pathname.match(postPath)?.[1]
  if (!shortcode) throw new Error('Pegá un enlace de una publicación o un reel de Instagram.')

  const path = '/p/' + shortcode + '/'
  const publicPage = await web.page(path)
  const publicPost = Array.from(findInstagramPageData(publicPage.html, 'xig_polaris_media'))
    .find((item) => item.code === shortcode && item.if_not_gated_logged_out &&
      item.if_not_gated_logged_out.user?.is_private !== true)
  const publicItems = extractMedia(publicPost?.if_not_gated_logged_out)
  if (publicItems.length) return publicItems

  let status = publicPage.status
  if (web.authenticated) {
    const signed = await web.query({
      name: 'PolarisPostActionLoadPostQuery',
      docId: '27128499623469141',
      referer: INSTAGRAM_ORIGIN + path,
      variables: { shortcode, __relay_internal__pv__PolarisAIGMMediaWebLabelEnabledrelayprovider: false },
    })
    status = signed.status ?? status
    const posts = signed.data?.xdt_api__v1__media__shortcode__web_info?.items
    const post = Array.isArray(posts) ? posts.find((item) => item?.code === shortcode) : undefined
    if (post?.user?.is_private === true) throw new Error('La publicación pertenece a una cuenta privada.')
    if (post?.user?.is_private === false || publicPost) {
      const items = extractMedia(post)
      if (items.length) return items
    }
  }

  if (status === 429) throw new Error('Instagram limitó las descargas desde el servidor (HTTP 429). Probá más tarde.')
  throw new Error('Instagram no devolvió archivos para este enlace. Revisá si la publicación sigue disponible y es pública.')
}
