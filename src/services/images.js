import { edge, uploadCredentials } from './api'
export const accepts = 'image/jpeg,image/png,image/webp'
export async function prepare(file, purpose, limit) {
  if (!accepts.split(',').includes(file.type) || file.size > limit * 1048576)
    throw Error('Choose a JPG, PNG or WebP up to ' + limit + ' MB.')
  let original
  try {
    original = await createImageBitmap(file)
  } catch {
    throw Error('Unable to read this image.')
  }
  const scale = Math.min(
    1,
    { post: 2048, avatar: 640, badge: 160 }[purpose] / Math.max(original.width, original.height),
  )
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(original.width * scale))
  canvas.height = Math.max(1, Math.round(original.height * scale))
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(original, 0, 0, canvas.width, canvas.height)
  original.close()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.87))
  if (!blob || blob.size > limit * 1048576) throw Error('Please choose a smaller image.')
  return blob
}
export async function upload(blob, purpose, options = {}) {
  const data = new FormData()
  data.append('file', blob, 'upload.webp')
  data.append('purpose', purpose)
  if (options.id) data.append('upload_id', options.id)
  if (options.onProgress) {
    const credentials = await uploadCredentials()
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      const abort = () => xhr.abort()
      const finish = (error, path) => {
        options.signal?.removeEventListener('abort', abort)
        if (error) reject(error)
        else resolve(path)
      }
      if (options.signal?.aborted) return reject(new DOMException('Upload cancelled.', 'AbortError'))
      xhr.open('POST', credentials.url)
      for (const [name, value] of Object.entries(credentials.headers)) xhr.setRequestHeader(name, value)
      xhr.timeout = 120000
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable)
          options.onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)))
      }
      xhr.onload = () => {
        let result
        try {
          result = JSON.parse(xhr.responseText)
        } catch {
          /* Handled as an invalid server response. */
        }
        if (xhr.status >= 200 && xhr.status < 300 && result?.path) finish(null, result.path)
        else finish(Error(result?.error || 'Image upload failed. Please retry.'))
      }
      xhr.onerror = () => finish(Error('Connection interrupted. Check your network and retry.'))
      xhr.ontimeout = () => finish(Error('Upload timed out. Check your network and retry.'))
      xhr.onabort = () =>
        finish(new DOMException('Upload cancelled. Retry when you are ready.', 'AbortError'))
      options.signal?.addEventListener('abort', abort, { once: true })
      xhr.send(data)
    })
  }
  return (await edge(data)).path
}
export function cleanup() {
  edge({ operation: 'cleanup' }).catch(() => {})
}
