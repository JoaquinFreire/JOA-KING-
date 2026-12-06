import { load } from 'cheerio'
import { createInstagramWeb, findInstagramPageData, INSTAGRAM_ORIGIN } from './instagram-web.js'

function readProfileMeta(html, username) {
  if (!html) return {}
  const $ = load(html)
  const meta = (property) => $('meta[property="' + property + '"]').attr('content')
  const pageUrl = URL.canParse(meta('og:url')) ? new URL(meta('og:url')) : null
  if (meta('og:type') !== 'profile' || !pageUrl || !['www.instagram.com', 'instagram.com'].includes(pageUrl.hostname) ||
      pageUrl.pathname.replace(/^\/|\/$/g, '').toLowerCase() !== username.toLowerCase()) return {}

  const ids = new Set(Array.from(html.matchAll(/"profile_id"\s*:\s*"?(\d+)/g), (match) => match[1]))
  const title = meta('og:title') || ''
  const handlePosition = title.toLowerCase().indexOf('(@' + username.toLowerCase() + ')')
  const description = meta('og:description') || ''
  const count = (labels) => {
    const pattern = new RegExp('(?:^|[,·]\\s*)([\\d.,\\u00a0 ]+)\\s+(?:' + labels + ')\\b', 'i')
    const value = description.match(pattern)?.[1]
    return value ? Number(value.replace(/\D/g, '')) : undefined
  }
  return {
    username,
    pk: ids.size === 1 ? ids.values().next().value : undefined,
    full_name: handlePosition > 0 ? title.slice(0, handlePosition).trim() : '',
    profile_pic_url: meta('og:image'),
    follower_count: count('Followers|Seguidores'),
    following_count: count('Following|Seguidos|Siguiendo'),
    media_count: count('Posts|Publicaciones'),
  }
}

export async function fetchInstagramProfile(username, options) {
  if (!/^[a-zA-Z0-9._]{1,30}$/.test(username)) throw new Error('El usuario de Instagram no es válido.')
  const web = await createInstagramWeb(options)
  const path = '/' + username + '/'
  const matches = (user) => user?.username?.toLowerCase() === username.toLowerCase()
  const publicPage = await web.page(path)
  const publicProfile = Array.from(findInstagramPageData(publicPage.html, 'xig_user_by_username')).find(matches)
  const publicMeta = readProfileMeta(publicPage.html, username)
  let user = publicProfile || publicMeta
  let lastStatus = publicPage.status

  if (web.authenticated) {
    try {
      const signedPage = await web.page(path, true)
      lastStatus = signedPage.status
      const signedMeta = readProfileMeta(signedPage.html, username)
      const profileId = user.pk || signedMeta.pk
      if (signedMeta.username && !user.username) user = signedMeta
      if (profileId) {
        const result = await web.query({
          name: 'PolarisProfilePageContentQuery',
          docId: '27937681195819736',
          referer: INSTAGRAM_ORIGIN + path,
          html: signedPage.html,
          variables: {
            id: String(profileId),
            render_surface: 'PROFILE',
            enable_integrity_filters: true,
            __relay_internal__pv__PolarisCannesGuardianExperienceEnabledrelayprovider: true,
            __relay_internal__pv__PolarisCASB976ProfileEnabledrelayprovider: false,
            __relay_internal__pv__PolarisRepostsConsumptionEnabledrelayprovider: false,
            __relay_internal__pv__PolarisWebSchoolsEnabledrelayprovider: false,
          },
        })
        lastStatus = result.status ?? lastStatus
        if (matches(result.data?.user)) user = { ...user, ...result.data.user }
      }
    } catch (error) {
      if (!matches(user)) throw error
    }
  }

  if (!matches(user)) {
    if (lastStatus === 429) throw new Error('Instagram limitó temporalmente las consultas desde el servidor (HTTP 429).')
    if (lastStatus === 404) throw new Error('Instagram devolvió 404 al abrir el perfil. Revisá si el nombre de usuario cambió.')
    throw new Error('Instagram no devolvió el perfil desde el servidor (HTTP ' + lastStatus + ').')
  }

  const picture = user.profile_pic_url_hd || user.hd_profile_pic_url_info?.url || user.profile_pic_url || user.profile_pic_url_info?.url || ''
  return {
    username: user.username,
    full_name: user.full_name || '',
    pk: user.pk || user.id || '',
    follower_count: user.follower_count ?? user.edge_followed_by?.count,
    following_count: user.following_count ?? user.edge_follow?.count,
    media_count: user.media_count ?? user.all_media_count ?? user.edge_owner_to_timeline_media?.count,
    is_private: user.is_private,
    is_verified: user.is_verified,
    biography: user.biography || '',
    profile_pic_url: user.profile_pic_url || user.profile_pic_url_info?.url || picture,
    profile_pic_url_hd: picture,
    url: INSTAGRAM_ORIGIN + '/' + user.username + '/',
  }
}
