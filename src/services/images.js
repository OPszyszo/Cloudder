import { edge } from './api'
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
export async function upload(blob, purpose) {
  const data = new FormData()
  data.append('file', blob, 'upload.webp')
  data.append('purpose', purpose)
  return (await edge(data)).path
}
export function cleanup() {
  edge({ operation: 'cleanup' }).catch(() => {})
}
