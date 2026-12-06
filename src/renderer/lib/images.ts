import type { PendingImage } from '../store'

// Pictures attached to a chat are resized here, on this PC, before they go anywhere: a phone photo
// of a textbook page is several megabytes, and models read a 1600-pixel picture just as well.

export const IMAGE_EXTENSIONS = '.png,.jpg,.jpeg,.webp,.gif,.bmp'
const MAX_SIDE = 1600
const MAX_FILE_BYTES = 40 * 1024 * 1024

export const isImageFile = (file: File): boolean =>
  /^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)

let counter = 0

export async function readImage(file: File): Promise<PendingImage> {
  if (file.size > MAX_FILE_BYTES) throw new Error('This picture is larger than 40 MB')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error("This picture couldn't be opened")
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error("This picture couldn't be opened")
  // Transparent areas become white, the way a page looks.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const url = canvas.toDataURL('image/jpeg', 0.85)
  counter += 1
  return {
    id: `image-${Date.now()}-${counter}`,
    name: file.name || 'Pasted picture',
    mime: 'image/jpeg',
    data: url.slice(url.indexOf(',') + 1),
    preview: url,
  }
}

/** Pictures already in a chat, loaded once each from Amber's database. */
const loaded = new Map<string, Promise<string>>()
export function imageUrl(id: string): Promise<string> {
  let url = loaded.get(id)
  if (!url) {
    url = window.amber.chat.image(id)
    url.catch(() => loaded.delete(id))
    loaded.set(id, url)
  }
  return url
}
