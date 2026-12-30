import { useEffect, useState } from 'react'
import { api } from '../services/api.js'

export default function Download({ id, className }) {
  const [url, setUrl] = useState(api.readOnly ? null : api.downloadUrl(id))
  useEffect(() => {
    if (api.readOnly) api.fileUrl(id).then(setUrl).catch(() => setUrl(null))
  }, [id])
  return url ? <a className={className} href={url} download={api.readOnly || undefined}>Download</a> : null
}
