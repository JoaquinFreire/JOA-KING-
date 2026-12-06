import { readFile } from 'node:fs/promises'
import { load } from 'cheerio'

const instagram = 'https://www.instagram.com'
const sessionPath = new URL('../instagramarchivos/igdata/session.json', import.meta.url)
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const pageHeaders = {
  Accept: 'text/html',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
}

const loadSession = async () => {
  const cookie = process.env.INSTAGRAM_COOKIE?.trim()
  if (cookie) return { cookie }
  try {
    return JSON.parse(await readFile(sessionPath, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw new Error('No se pudo leer la sesión local de Instagram. Configurá INSTAGRAM_COOKIE en el .env del bot.')
  }
}

const getCookieHeader = session => session?.cookie || Object.entries({
  ...session?.authorization_data,
  ...session?.cookies,
}).filter(([, value]) => value).map(([name, value]) => name + '=' + value).join('; ')

function readPageProfile(html, username) {
  const $ = load(html)
  let profile
  for (const script of $('script[type="application/json"]').toArray()) {
    const source = $(script).text()
    if (!source.includes('xig_user_by_username')) continue
    let payload
    try { payload = JSON.parse(source) } catch { continue }
    const pending = [payload]
    while (pending.length) {
      const item = pending.pop()
      if (!item || typeof item !== 'object') continue
      const user = item.xig_user_by_username
      if (user?.pk && user.username?.toLowerCase() === username.toLowerCase()) {
        profile = { ...profile, ...user }
      }
      for (const value of Object.values(item)) {
        if (value && typeof value === 'object') pending.push(value)
      }
    }
  }
  return profile
}

async function readSignedProfile(request, page, user, csrfToken) {
  const home = await request('/', { headers: pageHeaders })
  if (!home.ok) return
  const html = await home.text()
  const lsd = html.match(/"LSD",\s*\[\],\s*\{[^{}]*"token"\s*:\s*"([^"]+)"/)?.[1]
  const fbDtsg = html.match(/"DTSGInitialData",\s*\[\],\s*\{[^{}]*"token"\s*:\s*"([^"]+)"/)?.[1]
  const viewerId = html.match(/"IG_USER_EIMU"\s*:\s*"?(\d+)/)?.[1]
  if (!lsd || !fbDtsg || !viewerId) return
  const response = await request('/api/graphql', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Origin: instagram,
      Referer: page,
      'X-FB-LSD': lsd,
      'X-CSRFToken': csrfToken,
    },
    body: new URLSearchParams({
      av: viewerId,
      fb_dtsg: fbDtsg,
      lsd,
      doc_id: '27937681195819736',
      server_timestamps: 'true',
      variables: JSON.stringify({
        id: String(user.pk),
        render_surface: 'PROFILE',
        enable_integrity_filters: true,
        __relay_internal__pv__PolarisCannesGuardianExperienceEnabledrelayprovider: true,
        __relay_internal__pv__PolarisCASB976ProfileEnabledrelayprovider: false,
        __relay_internal__pv__PolarisRepostsConsumptionEnabledrelayprovider: false,
        __relay_internal__pv__PolarisWebSchoolsEnabledrelayprovider: false,
      }),
    }),
  })
  if (response.ok) return (await response.json())?.data?.user
}

export async function fetchInstagramProfile(username, { fetchImpl = fetch, timeoutMs = 120000, session } = {}) {
  if (!/^[a-zA-Z0-9._]{1,30}$/.test(username)) throw new Error('El usuario de Instagram no es válido.')
  const account = session === undefined ? await loadSession() : session
  const cookie = getCookieHeader(account)
  const sessionId = cookie.match(/(?:^|;\s*)sessionid=([^;]+)/)?.[1]
  const csrfToken = cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/)?.[1]
  const signal = AbortSignal.timeout(timeoutMs)
  const profilePath = '/' + username + '/'
  const profileUrl = instagram + profilePath
  const request = (path, options = {}, authenticated = true) => fetchImpl(new URL(path, instagram), {
    ...options,
    redirect: 'manual',
    headers: {
      'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8',
      'User-Agent': account?.user_agent || userAgent,
      ...(authenticated && cookie ? { Cookie: cookie } : {}),
      ...options.headers,
    },
    signal,
  })

  const page = await request(profilePath, { headers: pageHeaders }, false)
  let user = page.ok ? readPageProfile(await page.text(), username) : undefined
  if (user && sessionId && csrfToken) {
    const signed = await readSignedProfile(request, profileUrl, user, csrfToken).catch(() => undefined)
    if (signed?.username?.toLowerCase() === username.toLowerCase()) user = { ...user, ...signed }
  } else if (!user && sessionId && page.status !== 429) {
    const response = await request('/api/v1/users/web_profile_info/?' + new URLSearchParams({ username }), {
      headers: {
        Accept: 'application/json',
        Referer: profileUrl,
        'X-IG-App-ID': '936619743392459',
        'X-Requested-With': 'XMLHttpRequest',
        ...(csrfToken ? { 'X-CSRFToken': csrfToken } : {}),
      },
    })
    if (response.status === 429) throw new Error('Instagram limitó temporalmente las consultas. Probá más tarde.')
    if (response.ok) {
      const data = await response.json().catch(() => undefined)
      user = data?.data?.user || data?.user
    }
  }

  if (page.status === 429) throw new Error('Instagram limitó temporalmente las consultas. Probá más tarde.')
  if (user?.username?.toLowerCase() !== username.toLowerCase()) {
    const hint = sessionId
      ? 'Verificá que el usuario exista y que la sesión de INSTAGRAM_COOKIE siga activa.'
      : 'Verificá el usuario y configurá INSTAGRAM_COOKIE en el .env con sessionid, csrftoken y ds_user_id.'
    throw new Error('Instagram no devolvió los datos del perfil. ' + hint)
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
    url: instagram + '/' + user.username + '/',
  }
}
