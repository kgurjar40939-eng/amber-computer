import { useEffect, useState } from 'react'
import { imageUrl } from '../lib/images'

/** Pictures sent with a message, as thumbnails. Clicking one shows it full size. */
export function ChatImages({ ids }: { ids: string[] }) {
  const [urls, setUrls] = useState<string[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const key = ids.join(',')

  useEffect(() => {
    let alive = true
    void Promise.all(ids.map((id) => imageUrl(id).catch(() => ''))).then((list) => {
      if (alive) setUrls(list.filter(Boolean))
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (ids.length === 0) return null
  return (
    <>
      <div className="message-images">
        {urls.map((url, i) => (
          <button key={url.length + i} type="button" className="message-image" onClick={() => setOpen(url)} aria-label={`Show picture ${i + 1} full size`}>
            <img src={url} alt={`Picture ${i + 1}`} />
          </button>
        ))}
      </div>
      {open && (
        <div
          className="lightbox"
          role="dialog"
          aria-label="Picture"
          tabIndex={-1}
          ref={(el) => el?.focus()}
          onClick={() => setOpen(null)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(null)
          }}
        >
          <img src={open} alt="Picture, full size" />
        </div>
      )}
    </>
  )
}
