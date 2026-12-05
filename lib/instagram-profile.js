import { readFile } from 'node:fs/promises'

const sessionPath = new URL('../instagramarchivos/igdata/session.json', import.meta.url)
const getCookies = (session) => {
  const cookies = new Map()
  for (const [name, value] of Object.entries(session?.authorization_data || {})) {
    if (value) cookies.set(name, String(value))
  }
  for (const [name, value] of Object.entries(session?.cookies || {})) {
    if (value) cookies.set(name, String(value))
  }
  return [...cookies].map(([name, value]) => `${name}=${value}`).join('; ')
}

const loadSession = async () => {
  try {
    return JSON.parse(await readFile(sessionPath, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw new Error(`No se pudo leer la sesión local de Instagram: ${error.message}`)
  }
}

export async function fetchInstagramProfile(username, options = {}) {
  const { fetchImpl = fetch, timeoutMs = 120000 } = options
  const session = options.session === undefined ? await loadSession() : options.session
  const url = new URL('https://www.instagram.com/api/v1/users/web_profile_info/')
  url.searchParams.set('username', username)
  const cookie = getCookies(session)
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/json',
      'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8',
      ...(cookie ? { Cookie: cookie } : {}),
      Referer: `https://www.instagram.com/${username}/`,
      'User-Agent': session?.user_agent ||
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'X-IG-App-ID': '936619743392459',
      'X-Requested-With': 'XMLHttpRequest',
    },
    signal: AbortSignal.timeout(timeoutMs),
  })

  if (!response.ok) {
    const body = (await response.text()).replace(/\s+/g, ' ').slice(0, 300)
    if (response.status === 404 && /not-logged-in|page not found/i.test(body)) {
      const sessionHint = cookie
        ? 'Instagram no aceptó la sesión guardada; puede haber vencido o estar restringida.'
        : 'No se enviaron cookies de sesión. En Cafirexos, agrega una sesión válida en instagramarchivos/igdata/session.json; ese archivo es privado y no se sube a GitHub.'
      throw new Error(`Instagram devolvió su página 404/not-logged-in, no datos del perfil. ${sessionHint} Comprueba también que el usuario exista y esté escrito correctamente.`)
    }
    if ([401, 403, 429].includes(response.status)) {
      throw new Error(`Instagram rechazó la consulta (HTTP ${response.status}): ${body}`)
    }
    throw new Error(`Error de Instagram (HTTP ${response.status}): ${body}`)
  }

  const payload = await response.json()
  const user = payload?.data?.user || payload?.user
  if (!user?.username) throw new Error('Instagram no devolvió los datos del perfil.')
  const profilePicture = user.profile_pic_url_hd ||
    user.hd_profile_pic_url_info?.url ||
    user.profile_pic_url ||
    user.profile_pic_url_info?.url ||
    ''
  return {
    username: user.username,
    full_name: user.full_name || '',
    pk: user.pk || user.id || '',
    follower_count: user.edge_followed_by?.count ?? user.follower_count ?? 0,
    following_count: user.edge_follow?.count ?? user.following_count ?? 0,
    media_count: user.edge_owner_to_timeline_media?.count ?? user.media_count ?? 0,
    is_private: Boolean(user.is_private),
    is_verified: Boolean(user.is_verified),
    biography: user.biography || '',
    profile_pic_url: user.profile_pic_url || user.profile_pic_url_info?.url || profilePicture,
    profile_pic_url_hd: profilePicture,
    url: `https://www.instagram.com/${user.username}/`,
  }
}
