import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { BufferJSON } from '@whiskeysockets/baileys/lib/Utils/generics.js'

const RETRYABLE_FILE_ERRORS = new Set(['EBUSY', 'EPERM', 'EACCES', 'EMFILE', 'ENFILE'])
const RETRY_DELAYS_MS = [100, 250, 500, 1000]

const retryFileOperation = async (operation, label) => {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await operation()
      if (attempt) console.warn(`[AUTH] ${label} se completó después de ${attempt} reintento(s).`)
      return result
    } catch (error) {
      const wait = RETRY_DELAYS_MS[attempt]
      if (!wait || !RETRYABLE_FILE_ERRORS.has(error?.code)) throw error
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
}

const getAuthFilePath = (folder, filename) => path.join(
  folder,
  filename.replace(/\//g, '__').replace(/:/g, '-'),
)

export const withAuthStateFileRetry = (authState, folder) => {
  const originalKeys = authState.state.keys
  const originalGet = originalKeys.get.bind(originalKeys)
  const originalSet = originalKeys.set.bind(originalKeys)
  const keys = {
    ...originalKeys,
    async get(type, ids) {
      const result = await originalGet(type, ids)
      if (type !== 'device-list') return result

      for (const id of ids) {
        if (result[id] != null) continue
        const filePath = getAuthFilePath(folder, `${type}-${id}.json`)
        try {
          await retryFileOperation(() => stat(filePath), `La comprobación de ${path.basename(filePath)}`)
        } catch (error) {
          if (error?.code === 'ENOENT') continue
          throw error
        }
        const contents = await retryFileOperation(
          () => readFile(filePath, 'utf8'),
          `La lectura de ${path.basename(filePath)}`,
        )
        result[id] = JSON.parse(contents, BufferJSON.reviver)
      }
      return result
    },
    set(data) {
      return retryFileOperation(
        () => originalSet(data),
        'La escritura de claves de autenticación',
      )
    },
  }

  return {
    ...authState,
    state: { ...authState.state, keys },
    saveCreds: (...args) => retryFileOperation(
      () => authState.saveCreds(...args),
      'El guardado de credenciales',
    ),
  }
}
